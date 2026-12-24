// Mongo policy validation (v2). Structured JSON only — a string value is data, never
// executed as code. We scan *keys* for banned operators/stages, with a depth cap so
// hostile nesting fails as a clean 400 instead of a RangeError 500.
//
// The static helpers (one argument) keep the v1 fail-closed behaviour. Passing a policy
// enables v2 controls: aggregate stage allowlist/denylist, gated $lookup/$facet with
// depth/branch/collection caps, find operator/sort allowlists, and empty-filter policy.
import { QueryDeckError } from "@querydeck/core";
import type { MongoPolicy } from "@querydeck/types";

const ALWAYS_BLOCKED = new Set([
  "$out",
  "$merge",
  "$where",
  "$function",
  "$accumulator",
  "$currentOp",
  "$listLocalSessions",
  "$listSessions",
  "$collStats",
  "$indexStats",
  "$planCacheStats",
  "$changeStream",
  "$listSampledQueries",
]);

const CROSS_COLLECTION = new Set(["$lookup", "$graphLookup", "$unionWith"]);
const JS_OPS = new Set(["$where", "$function", "$accumulator"]);

const DEFAULT_UPDATE_OPS = new Set([
  "$set",
  "$unset",
  "$inc",
  "$mul",
  "$min",
  "$max",
  "$currentDate",
  "$rename",
  "$setOnInsert",
  "$push",
  "$pull",
  "$pullAll",
  "$addToSet",
  "$pop",
  "$bit",
]);

const MAX_DEPTH = 64;

function deny(message: string, code = "MONGO_PIPELINE_BLOCKED"): never {
  throw QueryDeckError.blocked(message, code, 400);
}

function findBanned(value: unknown, banned: Set<string>, depth = 0, maxDepth = MAX_DEPTH): string | null {
  if (depth > maxDepth) deny("query JSON is nested too deeply", "MONGO_QUERY_TOO_DEEP");
  if (Array.isArray(value)) {
    for (const v of value) {
      const h = findBanned(v, banned, depth + 1, maxDepth);
      if (h) return h;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (banned.has(k)) return k;
      const h = findBanned(v, banned, depth + 1, maxDepth);
      if (h) return h;
    }
  }
  return null;
}

function countKeys(value: unknown, depth = 0, maxDepth = MAX_DEPTH): number {
  if (depth > maxDepth) deny("query JSON is nested too deeply", "MONGO_QUERY_TOO_DEEP");
  if (Array.isArray(value)) return value.reduce((n, v) => n + countKeys(v, depth + 1, maxDepth), 0);
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).reduce(
      (n, [, v]) => n + 1 + countKeys(v, depth + 1, maxDepth),
      0,
    );
  }
  return 0;
}

function operatorKeys(value: unknown, out = new Set<string>(), depth = 0, maxDepth = MAX_DEPTH): Set<string> {
  if (depth > maxDepth) return out;
  if (Array.isArray(value)) {
    value.forEach((v) => operatorKeys(v, out, depth + 1, maxDepth));
    return out;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k.startsWith("$")) out.add(k);
      operatorKeys(v, out, depth + 1, maxDepth);
    }
  }
  return out;
}

export function validateFilter(
  filter: Record<string, unknown>,
  policy?: MongoPolicy,
  opts: { requireNonEmpty?: boolean } = {},
): void {
  if (!filter || typeof filter !== "object" || Array.isArray(filter)) {
    deny("filter must be a JSON object", "MONGO_FILTER_BLOCKED");
  }
  const cfg = policy?.mongo.find;
  const maxDepth = cfg?.maxDepth ?? MAX_DEPTH;
  if (cfg && countKeys(filter, 0, maxDepth) > cfg.maxFilterKeys) {
    deny(`filter has more than ${cfg.maxFilterKeys} keys`, "MONGO_FILTER_TOO_COMPLEX");
  }
  if (opts.requireNonEmpty && cfg?.emptyFilter === "deny" && Object.keys(filter).length === 0) {
    deny("empty filter is not allowed by this policy — add a predicate", "MONGO_EMPTY_FILTER");
  }
  const hit = findBanned(filter, JS_OPS, 0, maxDepth);
  if (hit) deny(`filter operator ${hit} is blocked (server-side JS)`, "MONGO_FILTER_BLOCKED");
  if (cfg && cfg.operatorAllow.length > 0) {
    for (const op of operatorKeys(filter, new Set(), 0, maxDepth)) {
      if (!cfg.operatorAllow.includes(op)) {
        deny(`filter operator ${op} is not in the policy allowlist`, "MONGO_OPERATOR_DENIED");
      }
    }
  }
}

export function validateSort(sort: Record<string, unknown> | undefined, policy?: MongoPolicy): void {
  if (!sort || !policy) return;
  const allow = policy.mongo.find.sortAllow;
  if (allow.length === 0) return;
  for (const field of Object.keys(sort)) {
    if (!allow.includes(field)) deny(`sort field "${field}" is not in the policy allowlist`, "MONGO_SORT_DENIED");
  }
}

export function validateProjection(projection: Record<string, unknown> | undefined, policy?: MongoPolicy): void {
  if (!policy) return;
  if (policy.controls.fields.forbidEmptyProjection && (!projection || Object.keys(projection).length === 0)) {
    deny("empty projection (all fields) is not allowed — request explicit fields", "MONGO_PROJECTION_REQUIRED");
  }
}

interface LookupInfo {
  collections: string[];
  maxDepth: number;
}

/** Validate the shape of a cross-collection stage and return its target collection. */
export function crossCollectionTarget(op: string, spec: unknown): string {
  if (op === "$unionWith") {
    if (typeof spec === "string") {
      if (spec.trim() === "") deny("$unionWith collection name must not be empty");
      return spec;
    }
    if (spec && typeof spec === "object" && !Array.isArray(spec)) {
      const coll = (spec as { coll?: unknown }).coll;
      if (typeof coll === "string" && coll.trim() !== "") return coll;
    }
    deny("$unionWith must be a collection name or { coll: string, pipeline?: [...] }");
  }
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    deny(`${op} specification must be an object with a collection name`);
  }
  const from = (spec as { from?: unknown }).from;
  if (typeof from !== "string" || from.trim() === "") {
    deny(`${op} requires a non-empty "from" collection name`);
  }
  return from;
}

function scanLookups(value: unknown, depth = 0, out: LookupInfo = { collections: [], maxDepth: 0 }): LookupInfo {
  if (Array.isArray(value)) {
    value.forEach((v) => scanLookups(v, depth, out));
    return out;
  }
  if (!value || typeof value !== "object") return out;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (CROSS_COLLECTION.has(k)) {
      out.maxDepth = Math.max(out.maxDepth, depth + 1);
      out.collections.push(crossCollectionTarget(k, v));
      if (v && typeof v === "object") scanLookups(v, depth + 1, out);
      continue;
    }
    scanLookups(v, depth, out);
  }
  return out;
}

/** Collection targets referenced by cross-collection stages anywhere in a pipeline. */
export function scanCrossCollectionTargets(pipeline: Record<string, unknown>[]): string[] {
  return scanLookups(pipeline).collections;
}

function scanFacets(value: unknown): number {
  let maxBranches = 0;
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) {
      v.forEach(walk);
      return;
    }
    if (!v || typeof v !== "object") return;
    for (const [k, child] of Object.entries(v as Record<string, unknown>)) {
      if (k === "$facet" && child && typeof child === "object" && !Array.isArray(child)) {
        maxBranches = Math.max(maxBranches, Object.keys(child).length);
      }
      walk(child);
    }
  };
  walk(value);
  return maxBranches;
}

/**
 * Recursively reject blocked stage operators ANYWHERE in a pipeline value — not just
 * at top level. With a policy, $lookup-class and $facet are allowed only when enabled.
 */
function assertNoBlockedStages(value: unknown, policy?: MongoPolicy, depth = 0): void {
  const maxDepth = policy?.controls.results.maxJsonDepth ?? MAX_DEPTH;
  if (depth > maxDepth) deny("query JSON is nested too deeply", "MONGO_QUERY_TOO_DEEP");
  if (Array.isArray(value)) {
    for (const v of value) assertNoBlockedStages(v, policy, depth + 1);
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (ALWAYS_BLOCKED.has(k)) {
        deny(`aggregation stage ${k} is blocked (write-capable, server-side JS or metadata)`);
      }
      if (CROSS_COLLECTION.has(k)) {
        crossCollectionTarget(k, v);
        if (!policy?.mongo.aggregate.lookup.enabled) {
          deny(`aggregation stage ${k} is blocked (cross-collection read not enabled)`);
        }
      }
      if (k === "$facet" && policy && !policy.mongo.aggregate.facet.enabled) {
        deny("aggregation stage $facet is not enabled by this policy");
      }
      assertNoBlockedStages(v, policy, depth + 1);
    }
  }
}

export function validatePipeline(pipeline: Record<string, unknown>[], policy?: MongoPolicy): void {
  if (!Array.isArray(pipeline)) deny("pipeline must be an array of stage objects");
  const agg = policy?.mongo.aggregate;
  if (agg && pipeline.length > agg.maxStages) {
    deny(`pipeline has ${pipeline.length} stages; policy allows ${agg.maxStages}`, "MONGO_PIPELINE_TOO_LONG");
  }
  for (const stage of pipeline) {
    if (!stage || typeof stage !== "object" || Array.isArray(stage)) deny("pipeline stage must be an object");
    const keys = Object.keys(stage);
    if (keys.length !== 1) deny("pipeline stage must have exactly one operator");
    const op = keys[0]!;
    if (ALWAYS_BLOCKED.has(op)) {
      deny(`aggregation stage ${op} is blocked (write-capable, server-side JS or metadata)`);
    }
    if (CROSS_COLLECTION.has(op)) {
      crossCollectionTarget(op, stage[op]);
      if (!agg?.lookup.enabled) {
        deny(`aggregation stage ${op} is blocked (cross-collection read not enabled)`);
      }
    }
    if (op === "$facet" && agg && !agg.facet.enabled) {
      deny("aggregation stage $facet is not enabled by this policy");
    }
    if (agg?.stagesDeny.includes(op)) deny(`aggregation stage ${op} is denied by this policy`);
    if (agg?.mode === "allowlist" && !agg.stagesAllow.includes(op)) {
      deny(`aggregation stage ${op} is not in the policy allowlist`);
    }
    const hit = findBanned(stage, JS_OPS);
    if (hit) deny(`banned operator ${hit} in pipeline`);
  }
  assertNoBlockedStages(pipeline, policy);

  if (agg?.lookup.enabled) {
    const lookups = scanLookups(pipeline);
    if (lookups.maxDepth > agg.lookup.maxDepth) {
      deny(
        `$lookup nesting depth ${lookups.maxDepth} exceeds policy limit ${agg.lookup.maxDepth}`,
        "MONGO_LOOKUP_DEPTH",
      );
    }
    if (agg.lookup.collectionsAllow.length > 0) {
      for (const collection of lookups.collections) {
        if (!agg.lookup.collectionsAllow.includes(collection)) {
          deny(`$lookup collection "${collection}" is not in the policy allowlist`, "MONGO_LOOKUP_DENIED");
        }
      }
    }
  }
  if (agg?.facet.enabled) {
    const branches = scanFacets(pipeline);
    if (branches > agg.facet.maxBranches) {
      deny(`$facet has more than ${agg.facet.maxBranches} branches`, "MONGO_FACET_TOO_WIDE");
    }
  }
}

/**
 * Updates may be operator objects OR (MongoDB 4.2+) aggregation pipelines. With a
 * policy, the allowed update operators and replacement-update mode come from it.
 */
/** Plain-document update (no $-operators, not a pipeline): MongoDB replaceOne semantics. */
export function isReplacementUpdate(update: unknown): boolean {
  if (!update || typeof update !== "object" || Array.isArray(update)) return false;
  const keys = Object.keys(update as Record<string, unknown>);
  return keys.length > 0 && keys.every((key) => !key.startsWith("$"));
}

export function validateUpdate(update: unknown, policy?: MongoPolicy): void {
  if (Array.isArray(update)) {
    validatePipeline(update as Record<string, unknown>[], policy);
    return;
  }
  if (!update || typeof update !== "object") {
    deny("update must be a JSON object or an aggregation pipeline", "MONGO_UPDATE_BLOCKED");
  }
  const keys = Object.keys(update as Record<string, unknown>);
  if (keys.length === 0) deny("update must not be empty", "MONGO_UPDATE_BLOCKED");
  const dollarKeys = keys.filter((k) => k.startsWith("$"));
  if (dollarKeys.length > 0) {
    if (dollarKeys.length !== keys.length) {
      deny("update cannot mix $-operators and plain fields", "MONGO_UPDATE_BLOCKED");
    }
    const allowed = new Set(policy?.mongo.writes.updateOpsAllow ?? [...DEFAULT_UPDATE_OPS]);
    for (const k of dollarKeys) {
      if (!allowed.has(k)) deny(`update operator ${k} is not allowed`, "MONGO_UPDATE_BLOCKED");
    }
  } else if (policy && !policy.mongo.writes.replacement) {
    deny("replacement updates are not allowed — use update operators", "MONGO_REPLACEMENT_DENIED");
  }
  const hit = findBanned(update, JS_OPS);
  if (hit) deny(`banned operator ${hit} in update`, "MONGO_UPDATE_BLOCKED");
}

export function validateDocument(document: unknown, policy?: MongoPolicy, collection?: string): void {
  if (!document || typeof document !== "object" || Array.isArray(document)) {
    deny("document must be a JSON object", "MONGO_DOCUMENT_BLOCKED");
  }
  const hit = findBanned(document, JS_OPS);
  if (hit) deny(`banned operator ${hit} in document`, "MONGO_DOCUMENT_BLOCKED");
  if (policy && collection) {
    const required = policy.mongo.writes.requiredFields[collection] ?? [];
    for (const field of required) {
      if (!(field in (document as Record<string, unknown>))) {
        deny(`document is missing required field "${field}"`, "MONGO_DOCUMENT_INVALID");
      }
    }
  }
}

/** Collection-name pattern rules for writes (empty list = all collections). */
export function assertCollectionWritable(collection: string, policy?: MongoPolicy): void {
  const patterns = policy?.mongo.writes.collectionPatterns ?? [];
  if (patterns.length === 0) return;
  const ok = patterns.some((p) => {
    try {
      return new RegExp(p).test(collection);
    } catch {
      return false;
    }
  });
  if (!ok) deny(`collection "${collection}" does not match the writable pattern`, "MONGO_COLLECTION_DENIED");
}

export function isBroadFilter(filter: Record<string, unknown>): boolean {
  return Object.keys(filter).length === 0;
}
