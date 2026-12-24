// Mongo reads (v2) through the shared pipeline: resolve workspace → policy-aware
// validation → policy gate → effective limits (maxTimeMS on EVERY operation) →
// row filters / operator / sort / projection / index guards → caps + masking →
// ONE audit log entry.
import { randomUUID } from "node:crypto";
import {
  QueryDeckError,
  assertDangerousAllowed,
  assertResultBytes,
  bindingTargetFor,
  canBypassAgeWindow,
  fieldPathMaskMode,
  maskDocument,
  maskRows,
  maskValue,
  resolveMongoGuard,
  resolveWorkspaceForEngine,
  resultBytes,
  sha256Hex,
  withQueryLog,
  type Db,
  type ResolvedGuard,
} from "@querydeck/core";
import type {
  Actor,
  FindInput,
  FindResponse,
  AggregateInput,
  AggregateResponse,
  CountResponse,
  MongoExplainInput,
  MongoExplainResponse,
  MongoPolicy,
  MongoSortDir,
  MaskingMode,
} from "@querydeck/types";
import type { AggregateOptions, Collection, FindOptions } from "mongodb";
import { getClientForWorkspace } from "../connection/pool.js";
import {
  validatePipeline,
  validateFilter,
  validateSort,
  validateProjection,
  scanCrossCollectionTargets,
  crossCollectionTarget,
} from "../validation/pipeline.js";
import { withCancelable } from "./cancel.js";
import { assertMongoCollectionAccess, assertMongoCrossCollectionAccess } from "./access.js";

/** BSON → plain JSON (dates/ObjectIds become strings). One shared idiom. */
export function serialize(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const entries = Object.keys(value as Record<string, unknown>)
    .sort()
    .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`);
  return `{${entries.join(",")}}`;
}

/** Stable fingerprint for audit rows (key order does not change the hash). */
export function mongoFilterHash(value: unknown): string {
  return `sha256:${sha256Hex(stableJson(value ?? {}))}`;
}

function parseRowFilterObjects(policy: MongoPolicy, extra: Record<string, unknown>[] = []): Record<string, unknown>[] {
  const raw = [...policy.controls.rows.mandatoryFilters, ...policy.controls.rows.defaultFilters];
  const clauses: Record<string, unknown>[] = [];
  for (const text of raw) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw QueryDeckError.blocked(`row filter is not valid JSON: ${text}`, "MONGO_ROW_FILTER_INVALID", 500);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw QueryDeckError.blocked("row filter must be a JSON object", "MONGO_ROW_FILTER_INVALID", 500);
    }
    clauses.push(parsed as Record<string, unknown>);
  }
  clauses.push(...extra);
  return clauses;
}

/** Merge policy row filters (JSON objects) + extra clauses into a Mongo filter with $and. */
export function applyRowFilters(
  filter: Record<string, unknown>,
  policy: MongoPolicy,
  extra: Record<string, unknown>[] = [],
): Record<string, unknown> {
  const clauses = parseRowFilterObjects(policy, extra);
  if (clauses.length === 0) return filter;
  if (Object.keys(filter).length === 0) return clauses.length === 1 ? clauses[0]! : { $and: clauses };
  return { $and: [filter, ...clauses] };
}

function mergeExtraFilter(
  filter: Record<string, unknown>,
  extra: Record<string, unknown>[],
): Record<string, unknown> {
  const clauses = extra.filter((e) => Object.keys(e).length > 0);
  if (clauses.length === 0) return filter;
  if (Object.keys(filter).length === 0) return clauses.length === 1 ? clauses[0]! : { $and: clauses };
  return { $and: [filter, ...clauses] };
}

/**
 * Policy-aware validation shared by find and export: filter/sort/projection checks,
 * agent row filters. Returns the filter the operation actually runs with.
 */
export function prepareMongoReadQuery(
  req: {
    filter?: Record<string, unknown>;
    sort?: Record<string, MongoSortDir>;
    projection?: Record<string, unknown>;
  },
  actor: Actor,
  policy: MongoPolicy,
): Record<string, unknown> {
  const baseFilter = req.filter ?? {};
  validateFilter(baseFilter, actor.type === "agent" ? policy : undefined, {
    requireNonEmpty: actor.type === "agent",
  });
  validateSort(req.sort, actor.type === "agent" ? policy : undefined);
  validateProjection(req.projection, actor.type === "agent" ? policy : undefined);
  return actor.type === "agent" ? applyRowFilters(baseFilter, policy) : baseFilter;
}

/** Read paths honour the agent's primary/replica binding target. */
function resolveMongoRead(
  db: Db,
  actor: Actor,
  workspaceId: string,
): ReturnType<typeof resolveWorkspaceForEngine> {
  return resolveWorkspaceForEngine(db, workspaceId, "mongodb", bindingTargetFor(db, actor, workspaceId));
}

function hasEqualityOnIndexedField(filter: Record<string, unknown>, indexKeys: string[]): boolean {
  for (const field of indexKeys) {
    if (field in filter) return true;
    const and = filter.$and;
    if (Array.isArray(and)) {
      for (const clause of and) {
        if (clause && typeof clause === "object" && field in (clause as Record<string, unknown>)) return true;
      }
    }
  }
  return false;
}

async function enforceIndexPolicy(
  col: { estimatedDocumentCount: () => Promise<number>; listIndexes: () => { toArray: () => Promise<unknown[]> } },
  filter: Record<string, unknown>,
  policy: MongoPolicy,
): Promise<void> {
  const cfg = policy.mongo.find;
  if (!cfg.requireIndexedEquality && cfg.indexRequiredAbove <= 0) return;
  const estimated = await col.estimatedDocumentCount();
  if (estimated < cfg.indexRequiredAbove && !cfg.requireIndexedEquality) return;
  const indexes = (await col.listIndexes().toArray()) as Array<{ key?: Record<string, unknown> }>;
  const keys = indexes.flatMap((i) => Object.keys(i.key ?? {}));
  if (keys.length === 0 || !hasEqualityOnIndexedField(filter, keys)) {
    throw QueryDeckError.blocked(
      `collection has ~${estimated} documents and the filter has no equality on an indexed field`,
      "MONGO_INDEX_REQUIRED",
      403,
    );
  }
}

// --- maxAgeDays support -------------------------------------------------------------

const PREFERRED_AGE_FIELDS = [
  "created_at",
  "createdAt",
  "updated_at",
  "updatedAt",
  "timestamp",
  "ts",
  "occurred_at",
  "date",
];

function looksLikeDateValue(value: unknown): boolean {
  if (value instanceof Date) return true;
  if (typeof value === "string") {
    return /^\d{4}-\d{2}-\d{2}/.test(value) && !Number.isNaN(Date.parse(value));
  }
  return false;
}

export async function resolveMongoAgeFilter(
  col: Pick<Collection, "findOne">,
  policy: MongoPolicy,
  timeoutMs: number,
  bypass: boolean,
): Promise<Record<string, unknown> | null> {
  const days = policy.controls.rows.maxAgeDays;
  if (days == null || bypass) return null;
  const rawCol = col as unknown as {
    findOne?: (filter: Record<string, unknown>, options: { maxTimeMS: number }) => Promise<unknown>;
    find?: (
      filter: Record<string, unknown>,
      options: { limit: number; maxTimeMS: number },
    ) => {
      limit?: (n: number) => unknown;
      maxTimeMS?: (n: number) => unknown;
      toArray?: () => Promise<unknown[]>;
    };
  };
  let sample: Record<string, unknown> | null = null;
  if (typeof rawCol.findOne === "function") {
    sample = (await rawCol.findOne({}, { maxTimeMS: timeoutMs })) as Record<string, unknown> | null;
  } else if (typeof rawCol.find === "function") {
    let cursor: unknown = rawCol.find({}, { limit: 1, maxTimeMS: timeoutMs });
    const c = cursor as {
      limit?: (n: number) => unknown;
      maxTimeMS?: (n: number) => unknown;
      toArray?: () => Promise<unknown[]>;
    };
    if (typeof c.limit === "function") cursor = c.limit(1);
    if (typeof c.maxTimeMS === "function") cursor = c.maxTimeMS(timeoutMs);
    const rows = await (cursor as { toArray?: () => Promise<unknown[]> }).toArray?.();
    sample = ((rows?.[0] as Record<string, unknown> | undefined) ?? null);
  }
  if (!sample) return null;
  let field: string | null = null;
  for (const candidate of PREFERRED_AGE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(sample, candidate)) {
      field = candidate;
      break;
    }
  }
  if (!field) {
    for (const key of Object.keys(sample).sort()) {
      if (looksLikeDateValue(sample[key])) {
        field = key;
        break;
      }
    }
  }
  if (!field) {
    throw QueryDeckError.blocked(
      `this policy enforces rows.maxAgeDays=${days} but no timestamp/date field could be resolved on this collection — elevate or adjust the policy`,
      "MAX_AGE_UNENFORCEABLE",
      403,
    );
  }
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const sampleValue = sample[field];
  const threshold =
    typeof sampleValue === "string" && looksLikeDateValue(sampleValue)
      ? cutoff.toISOString()
      : typeof sampleValue === "number"
        ? cutoff.getTime()
        : cutoff;
  return { [field]: { $gte: threshold } };
}

function ageBypassFor(
  guard: ResolvedGuard<MongoPolicy>,
  op: string,
  dbName: string,
  collection: string,
): boolean {
  if (guard.policy.controls.rows.maxAgeDays == null) return true;
  return canBypassAgeWindow(guard, op, { db: dbName, collection });
}

// --- full-scan / cross-collection detection -----------------------------------------

function filterIsEmpty(filter: Record<string, unknown> | undefined): boolean {
  return !filter || Object.keys(filter).length === 0;
}

function aggregateIsFullScan(pipeline: Record<string, unknown>[]): boolean {
  let hasMatch = false;
  let hasLimit = false;
  for (const stage of pipeline) {
    if (!stage || typeof stage !== "object") continue;
    if ("$match" in stage) {
      const spec = stage.$match;
      if (spec && typeof spec === "object" && Object.keys(spec as object).length > 0) hasMatch = true;
    }
    if ("$limit" in stage) hasLimit = true;
  }
  return !hasMatch && !hasLimit;
}

async function assertCrossCollectionAllowed(
  db: Db,
  actor: Actor,
  workspaceId: string,
  client: ReturnType<typeof getClientForWorkspace>,
  dbName: string,
  pipeline: Record<string, unknown>[],
  policy: MongoPolicy,
): Promise<void> {
  for (const target of scanCrossCollectionTargets(pipeline)) {
    await assertMongoCrossCollectionAccess(db, actor, workspaceId, client, dbName, target, policy);
  }
}

function assertFullScanAllowed(
  db: Db,
  actor: Actor,
  workspaceId: string,
  dbName: string,
  collection: string,
): void {
  assertDangerousAllowed(db, actor, workspaceId, "mongodb", "fullScan", { db: dbName, collection });
}

/** True when agent row filters or an enforced age window already restrict the read. */
function hasEffectivePolicyFilter(
  guard: ResolvedGuard<MongoPolicy>,
  op: string,
  dbName: string,
  collection: string,
): boolean {
  if (guard.policy.controls.rows.maxAgeDays != null) {
    if (!ageBypassFor(guard, op, dbName, collection)) return true;
  }
  return parseRowFilterObjects(guard.policy).length > 0;
}

// --- aggregate lineage masking ------------------------------------------------------

interface AggregateLineage {
  /** field -> source document paths (e.g. "email", "profile.ssn"). */
  fields: Map<string, string[]>;
  /** True while fields pass through unchanged under the same names. */
  wildcard: boolean;
  excluded: Set<string>;
  opaque: boolean;
}

function sourcePathsInExpr(value: unknown, out: Set<string>, depth = 0): boolean {
  // Returns true when the expression could not be traced (e.g. $$ROOT).
  if (depth > 100) return true;
  if (typeof value === "string") {
    if (value.startsWith("$$")) {
      if (value.startsWith("$$ROOT") || value.startsWith("$$CURRENT")) return true;
      return false;
    }
    if (value.startsWith("$") && value.length > 1) {
      out.add(value.slice(1));
    }
    return false;
  }
  if (Array.isArray(value)) {
    let opaque = false;
    for (const v of value) if (sourcePathsInExpr(v, out, depth + 1)) opaque = true;
    return opaque;
  }
  if (!value || typeof value !== "object") return false;
  let opaque = false;
  for (const v of Object.values(value as Record<string, unknown>)) {
    if (sourcePathsInExpr(v, out, depth + 1)) opaque = true;
  }
  return opaque;
}

function resolveInputPath(lineage: AggregateLineage, sourcePath: string, out: Set<string>): void {
  const mapped = lineage.fields.get(sourcePath);
  if (mapped) {
    for (const p of mapped) out.add(p);
    return;
  }
  const root = sourcePath.split(".")[0]!;
  const mappedRoot = lineage.fields.get(root);
  if (mappedRoot) {
    const rest = sourcePath.slice(root.length);
    for (const p of mappedRoot) out.add(`${p}${rest}`);
    return;
  }
  if (lineage.wildcard && !lineage.excluded.has(root)) out.add(sourcePath);
}

function traceAggregateLineage(pipeline: Record<string, unknown>[]): AggregateLineage {
  const lineage: AggregateLineage = {
    fields: new Map(),
    wildcard: true,
    excluded: new Set(),
    opaque: false,
  };
  for (const stage of pipeline) {
    if (!stage || typeof stage !== "object") continue;
    const keys = Object.keys(stage);
    if (keys.length !== 1) continue;
    const op = keys[0]!;
    const spec = stage[op];

    if (op === "$project") {
      if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
        lineage.opaque = true;
        continue;
      }
      const entries = Object.entries(spec as Record<string, unknown>);
      const hasExclusion = entries.some(([, v]) => v === 0 || v === false);
      const hasInclusion = entries.some(([, v]) => v !== 0 && v !== false);
      if (hasExclusion && !hasInclusion) {
        for (const [key, v] of entries) if (v === 0 || v === false) lineage.excluded.add(key);
        continue;
      }
      const next = new Map<string, string[]>();
      let nextWildcard = false;
      for (const [key, value] of entries) {
        if (value === 0 || value === false) continue;
        if (value === 1 || value === true) {
          const sources = new Set<string>();
          if (lineage.fields.has(key)) {
            resolveInputPath(lineage, key, sources);
          } else if (lineage.wildcard && !lineage.excluded.has(key)) {
            sources.add(key);
          } else {
            lineage.opaque = true;
          }
          next.set(key, [...sources]);
          continue;
        }
        const refs = new Set<string>();
        const exprOpaque = sourcePathsInExpr(value, refs);
        if (exprOpaque) lineage.opaque = true;
        const sources = new Set<string>();
        for (const ref of refs) resolveInputPath(lineage, ref, sources);
        next.set(key, [...sources]);
      }
      lineage.fields = next;
      lineage.wildcard = nextWildcard;
      lineage.excluded = new Set();
      continue;
    }

    if (op === "$addFields" || op === "$set") {
      if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
        lineage.opaque = true;
        continue;
      }
      for (const [key, value] of Object.entries(spec as Record<string, unknown>)) {
        const refs = new Set<string>();
        if (sourcePathsInExpr(value, refs)) lineage.opaque = true;
        const sources = new Set<string>();
        for (const ref of refs) resolveInputPath(lineage, ref, sources);
        lineage.fields.set(key, [...sources]);
        lineage.excluded.delete(key);
      }
      continue;
    }

    if (op === "$unset") {
      const list = Array.isArray(spec) ? spec : [spec];
      for (const item of list) if (typeof item === "string") lineage.excluded.add(item);
      continue;
    }

    if (op === "$group") {
      if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
        lineage.opaque = true;
        continue;
      }
      const next = new Map<string, string[]>();
      for (const [key, value] of Object.entries(spec as Record<string, unknown>)) {
        const refs = new Set<string>();
        if (sourcePathsInExpr(value, refs)) lineage.opaque = true;
        const sources = new Set<string>();
        for (const ref of refs) resolveInputPath(lineage, ref, sources);
        next.set(key, [...sources]);
      }
      lineage.fields = next;
      lineage.wildcard = false;
      lineage.excluded = new Set();
      continue;
    }

    if (op === "$replaceRoot" || op === "$replaceWith") {
      const expr = op === "$replaceRoot" ? (spec as { newRoot?: unknown } | null)?.newRoot : spec;
      const refs = new Set<string>();
      if (sourcePathsInExpr(expr, refs)) lineage.opaque = true;
      if (refs.size === 0) {
        lineage.fields = new Map();
        lineage.wildcard = false;
        lineage.opaque = true;
      } else {
        // Complex replacements are untraceable field-by-field; fail closed.
        lineage.fields = new Map();
        lineage.wildcard = false;
        lineage.opaque = true;
      }
      continue;
    }

    if (op === "$count") {
      lineage.fields = new Map();
      lineage.wildcard = false;
      lineage.excluded = new Set();
      continue;
    }

    if (op === "$lookup" || op === "$graphLookup") {
      const asField =
        spec && typeof spec === "object" && !Array.isArray(spec) ? (spec as { as?: unknown }).as : undefined;
      if (typeof asField === "string") {
        // Foreign documents cannot be traced through the local collection's field
        // rules; mark opaque and mask nested credential-like keys via maskDocument.
        lineage.fields.set(asField, []);
        lineage.excluded.delete(asField);
      }
      continue;
    }
  }
  return lineage;
}

interface CrossStage {
  target: string;
  as?: string;
  pipeline?: Record<string, unknown>[];
}

/** Collect cross-collection stages with their nested pipelines and `as` fields. */
function crossStages(pipeline: Record<string, unknown>[]): CrossStage[] {
  const out: CrossStage[] = [];
  for (const stage of pipeline) {
    if (!stage || typeof stage !== "object") continue;
    for (const op of ["$lookup", "$graphLookup", "$unionWith"]) {
      if (!(op in stage)) continue;
      const spec = stage[op];
      out.push({
        target: crossCollectionTarget(op, spec),
        as: spec && typeof spec === "object" && typeof (spec as { as?: unknown }).as === "string"
          ? (spec as { as: string }).as
          : undefined,
        pipeline:
          spec && typeof spec === "object" && Array.isArray((spec as { pipeline?: unknown }).pipeline)
            ? ((spec as { pipeline: Record<string, unknown>[] }).pipeline)
            : undefined,
      });
    }
  }
  return out;
}

function strongerMode(a: MaskingMode | null, b: MaskingMode | null): MaskingMode | null {
  if (!a) return b;
  if (!b) return a;
  const rank: Record<MaskingMode, number> = { off: 0, partial: 1, hash: 2, redact: 3 };
  return rank[a] >= rank[b] ? a : b;
}

/** Mask a single document or an array of documents with a foreign pipeline/collection. */
function maskForeignNested(
  raw: unknown,
  pipeline: Record<string, unknown>[] | undefined,
  target: string,
  policy: MongoPolicy,
): unknown {
  const applyOne = (doc: unknown): unknown => {
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) return doc;
    if (pipeline) {
      return maskMongoAggregateDocuments(pipeline, [doc as Record<string, unknown>], target, policy)[0];
    }
    const pii = policy.controls.rows.piiClasses[target];
    return maskDocument(doc, policy.controls.fields, target, "query", "", undefined, pii);
  };
  return Array.isArray(raw) ? raw.map(applyOne) : applyOne(raw);
}

/** Masking modes for output keys that can come from `$unionWith` foreign documents. */
function unionForeignModes(
  stages: CrossStage[],
  policy: MongoPolicy,
): Map<string, MaskingMode> {
  const out = new Map<string, MaskingMode>();
  const fields = policy.controls.fields;
  for (const stage of stages) {
    const pii = policy.controls.rows.piiClasses[stage.target];
    if (stage.pipeline) {
      const lineage = traceAggregateLineage(stage.pipeline);
      if (lineage.opaque && lineage.fields.size === 0) {
        // Cannot prove source fields; every output key is masked fail-closed.
        out.set("*", fields.mode === "off" ? "redact" : fields.mode);
        continue;
      }
      for (const [key, paths] of lineage.fields) {
        if (paths.length === 0) continue;
        for (const path of paths) {
          const mode = fieldPathMaskMode(fields, stage.target, "query", path, pii);
          if (mode && mode !== "off") out.set(key, strongerMode(out.get(key) ?? null, mode)!);
        }
      }
      if (lineage.wildcard || lineage.opaque) {
        // Wildcard/opaque foreign projection: fall back to output-key rules.
        for (const [key] of lineage.fields) {
          const mode = fieldPathMaskMode(fields, undefined, "query", key);
          if (mode && mode !== "off") out.set(key, strongerMode(out.get(key) ?? null, mode)!);
        }
      }
    }
  }
  return out;
}

export function maskMongoAggregateDocuments(
  pipeline: Record<string, unknown>[],
  documents: Record<string, unknown>[],
  collection: string,
  policy: MongoPolicy,
): Record<string, unknown>[] {
  const lineage = traceAggregateLineage(pipeline);
  const stages = crossStages(pipeline);
  const lookups = new Map<string, CrossStage>();
  const unions: CrossStage[] = [];
  for (const stage of stages) {
    if (stage.as) lookups.set(stage.as, stage);
    else if (!stage.pipeline || stage.target) unions.push(stage);
  }
  const unionModes = unionForeignModes(unions, policy);
  const pii = policy.controls.rows.piiClasses[collection];
  const fields = policy.controls.fields;
  return documents.map((doc) => {
    const out: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(doc)) {
      let maskMode = null as ReturnType<typeof fieldPathMaskMode>;
      const mapped = lineage.fields.get(key);
      if (mapped) {
        for (const path of mapped) {
          const mode = fieldPathMaskMode(fields, collection, "query", path, pii);
          if (mode) {
            maskMode = mode;
            break;
          }
        }
      } else if (lineage.fields.size === 0 || lineage.wildcard) {
        const root = key.split(".")[0]!;
        if (lineage.wildcard && !lineage.excluded.has(root)) {
          maskMode = fieldPathMaskMode(fields, collection, "query", key, pii);
        } else if (lineage.opaque) {
          if (lineage.fields.size === 0 && lineage.opaque) {
            maskMode = fields.mode === "off" ? "redact" : fields.mode;
          } else {
            maskMode = fieldPathMaskMode(fields, collection, "query", key, pii);
          }
        } else {
          maskMode = fieldPathMaskMode(fields, collection, "query", key, pii);
        }
      } else if (lineage.opaque) {
        maskMode = fieldPathMaskMode(fields, collection, "query", key, pii);
      } else {
        // Explicit projection's auto-included _id or pass-through field.
        maskMode = fieldPathMaskMode(fields, collection, "query", key, pii);
      }
      // Secret output key itself remains masked fail-closed.
      if (!maskMode) maskMode = fieldPathMaskMode(fields, undefined, "query", key);
      maskMode = strongerMode(maskMode, unionModes.get(key) ?? unionModes.get("*") ?? null);
      const lookup = lookups.get(key);
      if (lookup && !maskMode && raw !== null && raw !== undefined) {
        // Mask foreign documents under the TARGET collection's field rules,
        // including aliases created inside a nested $lookup pipeline.
        out[key] = maskForeignNested(raw, lookup.pipeline, lookup.target, policy);
      } else if (maskMode) {
        out[key] = maskValue(raw, maskMode);
      } else if (raw && typeof raw === "object" && !(raw instanceof Date) && !Buffer.isBuffer(raw)) {
        out[key] = maskDocument(raw, fields, collection, "query", key, undefined, pii);
        if (unions.length > 0) {
          for (const stage of unions) {
            out[key] = maskDocument(
              out[key],
              fields,
              stage.target,
              "query",
              key,
              undefined,
              policy.controls.rows.piiClasses[stage.target],
            );
          }
        }
      } else {
        out[key] = raw;
      }
    }
    return out;
  });
}

function readByteCap(limits: { maxBytes: number }, policy: MongoPolicy, actor: Actor): number {
  return actor.type === "agent"
    ? Math.min(limits.maxBytes, policy.controls.results.maxBsonBytes)
    : limits.maxBytes;
}

function readPreferenceOption(
  actor: Actor,
  policy: MongoPolicy,
): { readPreference?: MongoPolicy["mongo"]["find"]["readPreference"] } {
  return actor.type === "agent" ? { readPreference: policy.mongo.find.readPreference } : {};
}

export async function findDocs(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: FindInput,
  requestId?: string,
): Promise<FindResponse> {
  const { db: dbName, collection } = req;
  const entry = {
    actor,
    workspaceId,
    operation: `mongo:find ${dbName}.${collection} ${JSON.stringify(req.filter ?? {}).slice(0, 200)}`,
    target: `${dbName}.${collection}`,
    filterHash: mongoFilterHash(req.filter ?? {}),
    largeScan: false,
    // Replay payload for the editor history (kept only when text retention is full).
    detail: {
      mode: "find",
      db: dbName,
      collection,
      filter: req.filter ?? {},
      projection: req.projection,
      sort: req.sort,
      limit: req.limit,
      skip: req.skip,
    },
  };
  return withQueryLog(
    db,
    entry,
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [{ op: "find", db: dbName, collection }]);
      const { limits, policy } = guard;
      const baseFilter = req.filter ?? {};
      if (actor.type === "agent" && policy.controls.results.requirePagination && req.limit === undefined) {
        if (!policy.controls.results.autoInjectLimit) {
          throw QueryDeckError.blocked(
            "this policy requires pagination — pass an explicit limit",
            "PAGINATION_REQUIRED",
            403,
          );
        }
      }
      const fullScan =
        filterIsEmpty(baseFilter) &&
        req.limit === undefined &&
        !policy.controls.results.autoInjectLimit &&
        !(actor.type === "agent" && hasEffectivePolicyFilter(guard, "find", dbName, collection));
      if (fullScan) entry.largeScan = true;
      let validatedFilter = prepareMongoReadQuery(req, actor, policy);
      if (actor.type === "agent" && policy.mongo.find.requireHint && !req.hint) {
        throw QueryDeckError.blocked("this policy requires an explicit index hint", "MONGO_HINT_REQUIRED", 403);
      }
      if (fullScan && actor.type === "agent" && !policy.controls.objects.viewOnly) {
        assertFullScanAllowed(db, actor, workspaceId, dbName, collection);
      }
      let limitInput = req.limit;
      if (actor.type === "agent" && policy.controls.results.requirePagination && limitInput === undefined) {
        limitInput = Math.min(limits.maxPageSize, limits.maxRows);
      }
      const limit = Math.min(Math.max(1, Math.floor(limitInput ?? 100)), limits.maxPageSize, limits.maxRows);
      const skip = Math.max(0, Math.floor(req.skip ?? 0));
      const { uri, ssl, connectTimeoutMs, tls } = resolveMongoRead(db, actor, workspaceId);
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const col = client.db(dbName).collection(collection);
      if (actor.type === "agent") {
        await assertMongoCollectionAccess(client, dbName, collection, policy);
        if (fullScan && policy.controls.objects.viewOnly) {
          assertFullScanAllowed(db, actor, workspaceId, dbName, collection);
        }
        const ageFilter = await resolveMongoAgeFilter(
          col,
          policy,
          limits.timeoutMs,
          ageBypassFor(guard, "find", dbName, collection),
        );
        if (ageFilter) validatedFilter = mergeExtraFilter(validatedFilter, [ageFilter]);
        await enforceIndexPolicy(col, validatedFilter, policy);
      }
      const started = Date.now();
      const findOptions: FindOptions = {
        projection: req.projection,
        sort: req.sort,
        hint: req.hint,
        // Fetch one extra row to detect a remaining tail without a second query.
        limit: limit + 1,
        skip,
        maxTimeMS: limits.timeoutMs,
        ...(actor.type === "agent"
          ? { ...readPreferenceOption(actor, policy), allowDiskUse: policy.mongo.find.allowDiskUse }
          : {}),
      };
      const rawDocs = await withCancelable(requestId, (signal) =>
        col
          .find(validatedFilter, signal ? { ...findOptions, signal } : findOptions)
          .toArray(),
      );
      const truncated = rawDocs.length > limit;
      if (truncated) entry.largeScan = true;
      const pageDocs = truncated ? rawDocs.slice(0, limit) : rawDocs;
      // Derive total from the bounded fetch in the common non-truncated case;
      // only run the extra countDocuments when more rows exist or skip passed the
      // collection and we cannot infer the total.
      let total = skip + pageDocs.length;
      if (truncated || (skip > 0 && pageDocs.length === 0)) {
        total = await withCancelable(requestId, (signal) =>
          col.countDocuments(validatedFilter, {
            maxTimeMS: limits.timeoutMs,
            ...(actor.type === "agent"
              ? { ...readPreferenceOption(actor, policy), allowDiskUse: policy.mongo.find.allowDiskUse }
              : {}),
            ...(signal ? { signal } : {}),
          }),
        );
      }
      const duration_ms = Date.now() - started;
      const pii = policy.controls.rows.piiClasses[collection];
      const documents =
        actor.type === "agent"
          ? maskRows(serialize(pageDocs) as Record<string, unknown>[], policy.controls.fields, collection, "query", pii)
          : (serialize(pageDocs) as Record<string, unknown>[]);
      assertResultBytes(resultBytes(documents), readByteCap(limits, policy, actor));
      if (truncated && actor.type === "agent" && policy.controls.results.truncation === "deny") {
        throw QueryDeckError.blocked(
          `result has more than ${limit} documents; this policy refuses truncation — narrow the filter or add skip/limit`,
          "RESULT_TRUNCATION_DENIED",
          413,
        );
      }
      return {
        query_id: randomUUID(),
        duration_ms,
        total,
        count: documents.length,
        limit,
        skip,
        documents,
        truncated,
        next_offset: truncated ? skip + documents.length : null,
      };
    },
    (r) => `${r.count}/${r.total} docs`,
  );
}

/** Explain a find or aggregate with the same policy validation as the underlying read. */
export async function explainDocs(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: MongoExplainInput,
  requestId?: string,
): Promise<MongoExplainResponse> {
  const { db: dbName, collection } = req;
  const entry = {
    actor,
    workspaceId,
    operation: `mongo:explain ${req.mode} ${dbName}.${collection}`,
    target: `${dbName}.${collection}`,
    filterHash:
      req.mode === "aggregate" ? mongoFilterHash(req.pipeline ?? []) : mongoFilterHash(req.filter ?? {}),
    largeScan: false,
  };
  return withQueryLog(
    db,
    entry,
    async () => {
      const op = req.mode === "aggregate" ? "aggregate" : "find";
      const guard = resolveMongoGuard(db, actor, workspaceId, [{ op, db: dbName, collection }]);
      const { limits, policy } = guard;
      const agentPolicy = actor.type === "agent" ? policy : undefined;
      const baseFilter = req.filter ?? {};
      const basePipeline = req.pipeline ?? [];
      const policyFiltered =
        actor.type === "agent" &&
        hasEffectivePolicyFilter(guard, req.mode === "aggregate" ? "aggregate" : "find", dbName, collection);
      const fullScan = policyFiltered
        ? false
        : policy.controls.results.autoInjectLimit
          ? false
          : req.mode === "aggregate"
            ? aggregateIsFullScan(basePipeline)
            : filterIsEmpty(baseFilter);
      if (fullScan) entry.largeScan = true;

      if (req.mode === "aggregate") {
        if (basePipeline.length === 0) {
          throw new QueryDeckError("pipeline is required for aggregate explain", "INVALID_REQUEST", 400);
        }
        validatePipeline(basePipeline, agentPolicy);
      } else {
        validateFilter(baseFilter, agentPolicy, { requireNonEmpty: actor.type === "agent" });
        validateSort(req.sort, agentPolicy);
        validateProjection(req.projection, agentPolicy);
      }
      const { uri, ssl, connectTimeoutMs, tls } = resolveMongoRead(db, actor, workspaceId);
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      let explainSpec: Record<string, unknown>;
      if (req.mode === "aggregate") {
        if (actor.type === "agent") {
          if (fullScan) assertFullScanAllowed(db, actor, workspaceId, dbName, collection);
          await assertCrossCollectionAllowed(db, actor, workspaceId, client, dbName, basePipeline, policy);
          await assertMongoCollectionAccess(client, dbName, collection, policy);
        }
        const col = client.db(dbName).collection(collection);
        const rowClauses = actor.type === "agent" ? parseRowFilterObjects(policy) : [];
        const ageFilter =
          actor.type === "agent"
            ? await resolveMongoAgeFilter(
                col,
                policy,
                limits.timeoutMs,
                ageBypassFor(guard, "aggregate", dbName, collection),
              )
            : null;
        const injected = [
          ...rowClauses.map((clause) => ({ $match: clause })),
          ...(ageFilter ? [{ $match: ageFilter }] : []),
        ];
        explainSpec = { aggregate: collection, pipeline: [...injected, ...basePipeline], cursor: {} };
      } else {
        if (actor.type === "agent") {
          if (fullScan) assertFullScanAllowed(db, actor, workspaceId, dbName, collection);
          await assertMongoCollectionAccess(client, dbName, collection, policy);
        }
        const col = client.db(dbName).collection(collection);
        let filter = actor.type === "agent" ? applyRowFilters(baseFilter, policy) : baseFilter;
        if (actor.type === "agent") {
          const ageFilter = await resolveMongoAgeFilter(
            col,
            policy,
            limits.timeoutMs,
            ageBypassFor(guard, "find", dbName, collection),
          );
          if (ageFilter) filter = mergeExtraFilter(filter, [ageFilter]);
        }
        explainSpec = {
          find: collection,
          filter,
          ...(req.projection ? { projection: req.projection } : {}),
          ...(req.sort ? { sort: req.sort } : {}),
        };
      }
      const started = Date.now();
      const result = await withCancelable(requestId, (signal) =>
        client.db(dbName).command(
          { explain: explainSpec, verbosity: "executionStats", maxTimeMS: limits.timeoutMs },
          {
            ...readPreferenceOption(actor, policy),
            ...(signal ? { signal } : {}),
          },
        ),
      );
      const duration_ms = Date.now() - started;
      const plan = serialize(result);
      assertResultBytes(resultBytes(plan), readByteCap(limits, policy, actor));
      return { duration_ms, plan };
    },
    (r) => `${r.duration_ms}ms`,
  );
}

export async function countDocs(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: { db: string; collection: string; filter?: Record<string, unknown>; estimated?: boolean },
  requestId?: string,
): Promise<CountResponse> {
  const entry = {
    actor,
    workspaceId,
    operation: `mongo:count ${req.db}.${req.collection}`,
    target: `${req.db}.${req.collection}`,
    filterHash: mongoFilterHash(req.filter ?? {}),
    largeScan: false,
  };
  return withQueryLog(
    db,
    entry,
    async () => {
      const baseFilter = req.filter ?? {};
      const op = req.estimated ? "estimatedCount" : "count";
      const guard = resolveMongoGuard(db, actor, workspaceId, [{ op, db: req.db, collection: req.collection }]);
      const { limits, policy } = guard;
      if (actor.type === "agent" && req.estimated && !policy.mongo.count.estimated) {
        throw QueryDeckError.blocked("estimated count is disabled by this policy", "MONGO_COUNT_DISABLED", 403);
      }
      validateFilter(baseFilter, actor.type === "agent" ? policy : undefined, {
        requireNonEmpty: actor.type === "agent",
      });
      const fullScan =
        filterIsEmpty(baseFilter) &&
        !(actor.type === "agent" && hasEffectivePolicyFilter(guard, op, req.db, req.collection));
      if (fullScan) {
        entry.largeScan = true;
        if (actor.type === "agent") {
          assertFullScanAllowed(db, actor, workspaceId, req.db, req.collection);
        }
      }
      let filter = actor.type === "agent" ? applyRowFilters(baseFilter, policy) : baseFilter;
      const { uri, ssl, connectTimeoutMs, tls } = resolveMongoRead(db, actor, workspaceId);
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const col = client.db(req.db).collection(req.collection);
      if (actor.type === "agent") {
        await assertMongoCollectionAccess(client, req.db, req.collection, policy);
        const ageFilter = await resolveMongoAgeFilter(
          col,
          policy,
          limits.timeoutMs,
          ageBypassFor(guard, op, req.db, req.collection),
        );
        if (ageFilter) filter = mergeExtraFilter(filter, [ageFilter]);
      }
      const started = Date.now();
      const opts = {
        maxTimeMS: limits.timeoutMs,
        ...readPreferenceOption(actor, policy),
        ...(actor.type === "agent" ? { allowDiskUse: policy.mongo.find.allowDiskUse } : {}),
      };
      const count =
        req.estimated && Object.keys(filter).length === 0
          ? await withCancelable(requestId, (signal) =>
              col.estimatedDocumentCount({ ...opts, ...(signal ? { signal } : {}) }),
            )
          : await withCancelable(requestId, (signal) =>
              col.countDocuments(filter, { ...opts, ...(signal ? { signal } : {}) }),
            );
      const result = { count, duration_ms: Date.now() - started };
      assertResultBytes(resultBytes(result), readByteCap(limits, policy, actor));
      return result;
    },
    (r) => `${r.count} docs`,
  );
}

export async function distinctDocs(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: { db: string; collection: string; field: string; filter?: Record<string, unknown> },
  requestId?: string,
): Promise<{ values: unknown[]; duration_ms: number }> {
  const entry = {
    actor,
    workspaceId,
    operation: `mongo:distinct ${req.db}.${req.collection}.${req.field}`,
    target: `${req.db}.${req.collection}`,
    filterHash: mongoFilterHash(req.filter ?? {}),
    largeScan: false,
  };
  return withQueryLog(
    db,
    entry,
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [
        { op: "distinct", db: req.db, collection: req.collection },
      ]);
      const { limits, policy } = guard;
      if (actor.type === "agent" && !policy.mongo.count.distinct) {
        throw QueryDeckError.blocked("distinct is disabled by this policy", "MONGO_DISTINCT_DISABLED", 403);
      }
      const baseFilter = req.filter ?? {};
      validateFilter(baseFilter, actor.type === "agent" ? policy : undefined, {
        requireNonEmpty: actor.type === "agent",
      });
      const fullScan =
        filterIsEmpty(baseFilter) &&
        !(actor.type === "agent" && hasEffectivePolicyFilter(guard, "distinct", req.db, req.collection));
      if (fullScan) {
        entry.largeScan = true;
        if (actor.type === "agent") {
          assertFullScanAllowed(db, actor, workspaceId, req.db, req.collection);
        }
      }
      let filter = actor.type === "agent" ? applyRowFilters(baseFilter, policy) : baseFilter;
      const { uri, ssl, connectTimeoutMs, tls } = resolveMongoRead(db, actor, workspaceId);
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const col = client.db(req.db).collection(req.collection);
      if (actor.type === "agent") {
        await assertMongoCollectionAccess(client, req.db, req.collection, policy);
        const ageFilter = await resolveMongoAgeFilter(
          col,
          policy,
          limits.timeoutMs,
          ageBypassFor(guard, "distinct", req.db, req.collection),
        );
        if (ageFilter) filter = mergeExtraFilter(filter, [ageFilter]);
      }
      const started = Date.now();
      const values = await withCancelable(requestId, (signal) =>
        col.distinct(req.field, filter, {
          maxTimeMS: limits.timeoutMs,
          ...readPreferenceOption(actor, policy),
          ...(signal ? { signal } : {}),
        }),
      );
      const serialized = serialize(values) as unknown[];
      const cappedValues = serialized.slice(0, limits.maxRows);
      const truncated = serialized.length > limits.maxRows;
      if (truncated) entry.largeScan = true;
      if (truncated && actor.type === "agent" && policy.controls.results.truncation === "deny") {
        throw QueryDeckError.blocked(
          `distinct result has ${serialized.length} values; this policy refuses truncation`,
          "RESULT_TRUNCATION_DENIED",
          413,
        );
      }
      const pii = policy.controls.rows.piiClasses[req.collection];
      const masked =
        actor.type === "agent"
          ? cappedValues.map((value) => {
              const mode = fieldPathMaskMode(policy.controls.fields, req.collection, "query", req.field, pii);
              if (mode) return maskValue(value, mode);
              if (value && typeof value === "object" && !Array.isArray(value)) {
                return maskDocument(value, policy.controls.fields, req.collection, "query", req.field, undefined, pii);
              }
              return value;
            })
          : cappedValues;
      assertResultBytes(resultBytes(masked), readByteCap(limits, policy, actor));
      return { values: masked, duration_ms: Date.now() - started };
    },
    (r) => `${r.values.length} values`,
  );
}

export async function aggregateDocs(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: AggregateInput,
  requestId?: string,
): Promise<AggregateResponse> {
  const entry = {
    actor,
    workspaceId,
    operation: `mongo:aggregate ${req.db}.${req.collection}`,
    target: `${req.db}.${req.collection}`,
    filterHash: mongoFilterHash(req.pipeline ?? []),
    largeScan: false,
    detail: { mode: "aggregate", db: req.db, collection: req.collection, pipeline: req.pipeline },
  };
  return withQueryLog(
    db,
    entry,
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [
        { op: "aggregate", db: req.db, collection: req.collection },
      ]);
      const { limits, policy } = guard;
      const fullScan =
        aggregateIsFullScan(req.pipeline) &&
        !policy.controls.results.autoInjectLimit &&
        !(actor.type === "agent" && hasEffectivePolicyFilter(guard, "aggregate", req.db, req.collection));
      if (fullScan) entry.largeScan = true;
      validatePipeline(req.pipeline, actor.type === "agent" ? policy : undefined);
      if (actor.type === "agent") {
        if (
          policy.controls.results.requirePagination &&
          !hasExplicitAggregateLimit(req.pipeline) &&
          !policy.controls.results.autoInjectLimit
        ) {
          throw QueryDeckError.blocked(
            "this policy requires pagination — add an explicit $limit stage",
            "PAGINATION_REQUIRED",
            403,
          );
        }
        if (fullScan) assertFullScanAllowed(db, actor, workspaceId, req.db, req.collection);
      }
      const { uri, ssl, connectTimeoutMs, tls } = resolveMongoRead(db, actor, workspaceId);
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      if (actor.type === "agent") {
        await assertCrossCollectionAllowed(db, actor, workspaceId, client, req.db, req.pipeline, policy);
      }
      const col = client.db(req.db).collection(req.collection);
      const rowClauses = actor.type === "agent" ? parseRowFilterObjects(policy) : [];
      let ageFilter: Record<string, unknown> | null = null;
      if (actor.type === "agent") {
        await assertMongoCollectionAccess(client, req.db, req.collection, policy);
        ageFilter = await resolveMongoAgeFilter(
          col,
          policy,
          limits.timeoutMs,
          ageBypassFor(guard, "aggregate", req.db, req.collection),
        );
      }
      const pipeline: Record<string, unknown>[] = [
        ...rowClauses.map((clause) => ({ $match: clause })),
        ...(ageFilter ? [{ $match: ageFilter }] : []),
        ...req.pipeline.map((stage) => structuredClone(stage)),
      ];
      const fetchCap = limits.maxRows + 1;
      let userLimited = false;
      if (policy.mongo.aggregate.forceTerminalLimit) {
        const last = pipeline[pipeline.length - 1];
        const lastLimit = last && typeof last === "object" ? (last as { $limit?: unknown }).$limit : undefined;
        if (typeof lastLimit === "number" && Number.isFinite(lastLimit)) {
          if (lastLimit <= limits.maxRows) {
            userLimited = true;
          } else {
            (last as Record<string, unknown>).$limit = Math.min(Math.floor(lastLimit), fetchCap);
          }
        } else {
          pipeline.push({ $limit: fetchCap });
        }
      }
      const aggregateOptions: AggregateOptions = {
        maxTimeMS: limits.timeoutMs,
        allowDiskUse: policy.mongo.find.allowDiskUse,
        ...readPreferenceOption(actor, policy),
      };
      const started = Date.now();
      const docs = await withCancelable(requestId, (signal) => {
        const cursor = col.aggregate(pipeline, {
          ...aggregateOptions,
          ...(signal ? { signal } : {}),
        });
        if (!policy.mongo.aggregate.forceTerminalLimit && typeof cursor.limit === "function") {
          cursor.limit(fetchCap);
        }
        return cursor.toArray();
      });
      const duration_ms = Date.now() - started;
      const rawDocuments = serialize(docs) as Record<string, unknown>[];
      const truncated = !userLimited && rawDocuments.length > limits.maxRows;
      if (truncated) entry.largeScan = true;
      if (truncated && actor.type === "agent" && policy.controls.results.truncation === "deny") {
        throw QueryDeckError.blocked(
          `aggregate result reached the ${limits.maxRows}-document cap; this policy refuses truncation — add a tighter $limit`,
          "RESULT_TRUNCATION_DENIED",
          413,
        );
      }
      const pageRaw = rawDocuments.slice(0, limits.maxRows);
      const documents =
        actor.type === "agent"
          ? maskMongoAggregateDocuments(req.pipeline, pageRaw, req.collection, policy)
          : pageRaw;
      assertResultBytes(resultBytes(documents), readByteCap(limits, policy, actor));
      return {
        query_id: randomUUID(),
        duration_ms,
        count: documents.length,
        documents,
        truncated,
        next_offset: truncated ? documents.length : null,
      };
    },
    (r) => `${r.count} docs`,
  );
}

function hasExplicitAggregateLimit(pipeline: Record<string, unknown>[]): boolean {
  return pipeline.some(
    (stage) => stage && typeof stage === "object" && typeof (stage as { $limit?: unknown }).$limit === "number",
  );
}
