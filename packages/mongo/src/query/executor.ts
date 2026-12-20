// Mongo reads (v2) through the shared pipeline: resolve workspace → policy-aware
// validation → policy gate → effective limits (maxTimeMS on EVERY operation) →
// row filters / operator / sort / projection / index guards → caps + masking →
// ONE audit log entry.
import { randomUUID } from "node:crypto";
import {
  QueryDeckError,
  assertResultBytes,
  bindingTargetFor,
  clampPageSize,
  maskRows,
  resolveMongoGuard,
  resolveWorkspaceForEngine,
  resultBytes,
  withQueryLog,
  type Db,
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
} from "@querydeck/types";
import { getClientForWorkspace } from "../connection/pool.js";
import { validatePipeline, validateFilter, validateSort, validateProjection } from "../validation/pipeline.js";
import { withCancelable } from "./cancel.js";

/** BSON → plain JSON (dates/ObjectIds become strings). One shared idiom. */
export function serialize(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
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

/** Merge policy row filters (JSON objects) into a Mongo filter with $and. */
function applyRowFilters(filter: Record<string, unknown>, policy: MongoPolicy): Record<string, unknown> {
  const raw = [...policy.controls.rows.mandatoryFilters, ...policy.controls.rows.defaultFilters];
  if (raw.length === 0) return filter;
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
  if (Object.keys(filter).length === 0) return clauses.length === 1 ? clauses[0]! : { $and: clauses };
  return { $and: [filter, ...clauses] };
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

export async function findDocs(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: FindInput,
  requestId?: string,
): Promise<FindResponse> {
  const { db: dbName, collection } = req;
  return withQueryLog(
    db,
    {
      actor,
      workspaceId,
      operation: `mongo:find ${dbName}.${collection} ${JSON.stringify(req.filter ?? {}).slice(0, 200)}`,
      target: `${dbName}.${collection}`,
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
    },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [{ op: "find", db: dbName, collection }]);
      const { limits, policy } = guard;
      const filter = prepareMongoReadQuery(req, actor, policy);
      if (actor.type === "agent" && policy.mongo.find.requireHint && !req.hint) {
        throw QueryDeckError.blocked("this policy requires an explicit index hint", "MONGO_HINT_REQUIRED", 403);
      }
      const limit = Math.min(clampPageSize(req.limit ?? 100), limits.maxRows);
      const skip = Math.max(0, Math.floor(req.skip ?? 0));
      const { uri, ssl, connectTimeoutMs, tls } = resolveMongoRead(db, actor, workspaceId);
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const col = client.db(dbName).collection(collection);
      if (actor.type === "agent") await enforceIndexPolicy(col, filter, policy);
      const started = Date.now();
      const [docs, total] = await withCancelable(requestId, (signal) =>
        Promise.all([
          col
            .find(filter, {
              projection: req.projection,
              sort: req.sort,
              hint: req.hint,
              limit,
              skip,
              maxTimeMS: limits.timeoutMs,
              ...(signal ? { signal } : {}),
              ...(actor.type === "agent" ? { readPreference: policy.mongo.find.readPreference } : {}),
            })
            .toArray(),
          col.countDocuments(filter, { maxTimeMS: limits.timeoutMs, ...(signal ? { signal } : {}) }),
        ]),
      );
      const duration_ms = Date.now() - started;
      const pii = policy.controls.rows.piiClasses[collection];
      const documents =
        actor.type === "agent"
          ? maskRows(serialize(docs) as Record<string, unknown>[], policy.controls.fields, collection, "query", pii)
          : (serialize(docs) as Record<string, unknown>[]);
      const byteCap =
        actor.type === "agent" ? Math.min(limits.maxBytes, policy.controls.results.maxBsonBytes) : limits.maxBytes;
      assertResultBytes(resultBytes(documents), byteCap);
      const truncated = total > skip + documents.length;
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
): Promise<MongoExplainResponse> {
  const { db: dbName, collection } = req;
  return withQueryLog(
    db,
    {
      actor,
      workspaceId,
      operation: `mongo:explain ${req.mode} ${dbName}.${collection}`,
      target: `${dbName}.${collection}`,
    },
    async () => {
      const op = req.mode === "aggregate" ? "aggregate" : "find";
      const guard = resolveMongoGuard(db, actor, workspaceId, [{ op, db: dbName, collection }]);
      const { limits, policy } = guard;
      const agentPolicy = actor.type === "agent" ? policy : undefined;
      let explainSpec: Record<string, unknown>;
      if (req.mode === "aggregate") {
        const pipeline = req.pipeline ?? [];
        if (pipeline.length === 0) throw new QueryDeckError("pipeline is required for aggregate explain", "INVALID_REQUEST", 400);
        validatePipeline(pipeline, agentPolicy);
        explainSpec = { aggregate: collection, pipeline, cursor: {} };
      } else {
        const baseFilter = req.filter ?? {};
        validateFilter(baseFilter, agentPolicy, { requireNonEmpty: actor.type === "agent" });
        validateSort(req.sort, agentPolicy);
        validateProjection(req.projection, agentPolicy);
        const filter = actor.type === "agent" ? applyRowFilters(baseFilter, policy) : baseFilter;
        explainSpec = {
          find: collection,
          filter,
          ...(req.projection ? { projection: req.projection } : {}),
          ...(req.sort ? { sort: req.sort } : {}),
        };
      }
      const { uri, ssl, connectTimeoutMs, tls } = resolveMongoRead(db, actor, workspaceId);
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const started = Date.now();
      const result = await client.db(dbName).command({
        explain: explainSpec,
        verbosity: "executionStats",
        maxTimeMS: limits.timeoutMs,
      });
      const duration_ms = Date.now() - started;
      const plan = serialize(result);
      assertResultBytes(resultBytes(plan), limits.maxBytes);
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
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `mongo:count ${req.db}.${req.collection}`, target: `${req.db}.${req.collection}` },
    async () => {
      const op = req.estimated ? "estimatedCount" : "count";
      const guard = resolveMongoGuard(db, actor, workspaceId, [{ op, db: req.db, collection: req.collection }]);
      const baseFilter = req.filter ?? {};
      validateFilter(baseFilter, actor.type === "agent" ? guard.policy : undefined);
      const filter = actor.type === "agent" ? applyRowFilters(baseFilter, guard.policy) : baseFilter;
      const { uri, ssl, connectTimeoutMs, tls } = resolveMongoRead(db, actor, workspaceId);
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const col = client.db(req.db).collection(req.collection);
      const started = Date.now();
      const count =
        req.estimated && Object.keys(filter).length === 0
          ? await withCancelable(requestId, (signal) =>
              col.estimatedDocumentCount({ maxTimeMS: guard.limits.timeoutMs, ...(signal ? { signal } : {}) }),
            )
          : await withCancelable(requestId, (signal) =>
              col.countDocuments(filter, { maxTimeMS: guard.limits.timeoutMs, ...(signal ? { signal } : {}) }),
            );
      return { count, duration_ms: Date.now() - started };
    },
    (r) => `${r.count} docs`,
  );
}

export async function distinctDocs(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: { db: string; collection: string; field: string; filter?: Record<string, unknown> },
): Promise<{ values: unknown[]; duration_ms: number }> {
  return withQueryLog(
    db,
    {
      actor,
      workspaceId,
      operation: `mongo:distinct ${req.db}.${req.collection}.${req.field}`,
      target: `${req.db}.${req.collection}`,
    },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [
        { op: "distinct", db: req.db, collection: req.collection },
      ]);
      const baseFilter = req.filter ?? {};
      validateFilter(baseFilter, actor.type === "agent" ? guard.policy : undefined);
      const filter = actor.type === "agent" ? applyRowFilters(baseFilter, guard.policy) : baseFilter;
      const { uri, ssl, connectTimeoutMs, tls } = resolveMongoRead(db, actor, workspaceId);
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const started = Date.now();
      const values = await client
        .db(req.db)
        .collection(req.collection)
        .distinct(req.field, filter, { maxTimeMS: guard.limits.timeoutMs });
      return { values: serialize(values) as unknown[], duration_ms: Date.now() - started };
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
  return withQueryLog(
    db,
    {
      actor,
      workspaceId,
      operation: `mongo:aggregate ${req.db}.${req.collection}`,
      target: `${req.db}.${req.collection}`,
      detail: { mode: "aggregate", db: req.db, collection: req.collection, pipeline: req.pipeline },
    },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [
        { op: "aggregate", db: req.db, collection: req.collection },
      ]);
      const { limits, policy } = guard;
      validatePipeline(req.pipeline, actor.type === "agent" ? policy : undefined);
      const { uri, ssl, connectTimeoutMs, tls } = resolveMongoRead(db, actor, workspaceId);
      // Push the row cap to the SERVER (the old code materialized the full result first).
      const pipeline: Record<string, unknown>[] = [...req.pipeline];
      const last = pipeline[pipeline.length - 1];
      if (last && typeof last.$limit === "number") {
        pipeline[pipeline.length - 1] = { $limit: Math.min(last.$limit, limits.maxRows) };
      } else {
        pipeline.push({ $limit: limits.maxRows });
      }
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const started = Date.now();
      const docs = await withCancelable(requestId, (signal) =>
        client
          .db(req.db)
          .collection(req.collection)
          .aggregate(pipeline, {
            maxTimeMS: limits.timeoutMs,
            allowDiskUse: policy.mongo.find.allowDiskUse,
            ...(signal ? { signal } : {}),
            ...(actor.type === "agent" ? { readPreference: policy.mongo.find.readPreference } : {}),
          })
          .toArray(),
      );
      const duration_ms = Date.now() - started;
      const pii = policy.controls.rows.piiClasses[req.collection];
      const documents =
        actor.type === "agent"
          ? maskRows(serialize(docs) as Record<string, unknown>[], policy.controls.fields, req.collection, "query", pii)
          : (serialize(docs) as Record<string, unknown>[]);
      const byteCap =
        actor.type === "agent" ? Math.min(limits.maxBytes, policy.controls.results.maxBsonBytes) : limits.maxBytes;
      assertResultBytes(resultBytes(documents), byteCap);
      const truncated = documents.length >= limits.maxRows;
      if (truncated && actor.type === "agent" && policy.controls.results.truncation === "deny") {
        throw QueryDeckError.blocked(
          `aggregate result reached the ${limits.maxRows}-document cap; this policy refuses truncation — add a tighter $limit`,
          "RESULT_TRUNCATION_DENIED",
          413,
        );
      }
      return { query_id: randomUUID(), duration_ms, count: documents.length, documents, truncated, next_offset: null };
    },
    (r) => `${r.count} docs`,
  );
}
