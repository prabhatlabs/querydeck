// Mongo reads (spec §8.3, §9.4) through the shared pipeline: resolve workspace →
// validate → policy gate → effective limits (maxTimeMS on EVERY operation — the old
// slice had no execution timeout at all) → caps → ONE audit log entry.
import { randomUUID } from "node:crypto";
import {
  assertResultBytes,
  clampPageSize,
  guardMongo,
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
} from "@querydeck/types";
import { getClientForWorkspace } from "../connection/pool.js";
import { validatePipeline, validateFilter } from "../validation/pipeline.js";

/** BSON → plain JSON (dates/ObjectIds become strings). One shared idiom. */
export function serialize(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

export async function findDocs(db: Db, actor: Actor, workspaceId: string, req: FindInput): Promise<FindResponse> {
  const { db: dbName, collection } = req;
  const filter = req.filter ?? {};
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `mongo:find ${dbName}.${collection} ${JSON.stringify(filter).slice(0, 200)}` },
    async () => {
      validateFilter(filter);
      const limits = guardMongo(db, actor, workspaceId, [{ op: "find", db: dbName, collection }]);
      const limit = Math.min(clampPageSize(req.limit ?? 100), limits.maxRows);
      const skip = Math.max(0, Math.floor(req.skip ?? 0));
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl);
      const col = client.db(dbName).collection(collection);
      const started = Date.now();
      const [docs, total] = await Promise.all([
        col
          .find(filter, { projection: req.projection, sort: req.sort, limit, skip, maxTimeMS: limits.timeoutMs })
          .toArray(),
        col.countDocuments(filter, { maxTimeMS: limits.timeoutMs }),
      ]);
      const duration_ms = Date.now() - started;
      const documents = serialize(docs) as Record<string, unknown>[];
      assertResultBytes(resultBytes(documents), limits.maxBytes);
      return { query_id: randomUUID(), duration_ms, total, count: documents.length, limit, skip, documents };
    },
    (r) => `${r.count}/${r.total} docs`,
  );
}

export async function countDocs(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: { db: string; collection: string; filter?: Record<string, unknown> },
): Promise<CountResponse> {
  const filter = req.filter ?? {};
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `mongo:count ${req.db}.${req.collection}` },
    async () => {
      validateFilter(filter);
      const limits = guardMongo(db, actor, workspaceId, [{ op: "find", db: req.db, collection: req.collection }]);
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl);
      const started = Date.now();
      const count = await client
        .db(req.db)
        .collection(req.collection)
        .countDocuments(filter, { maxTimeMS: limits.timeoutMs });
      return { count, duration_ms: Date.now() - started };
    },
    (r) => `${r.count} docs`,
  );
}

export async function aggregateDocs(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: AggregateInput,
): Promise<AggregateResponse> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `mongo:aggregate ${req.db}.${req.collection}` },
    async () => {
      validatePipeline(req.pipeline);
      const limits = guardMongo(db, actor, workspaceId, [{ op: "aggregate", db: req.db, collection: req.collection }]);
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      // Push the row cap to the SERVER (the old code materialized the full result first).
      const pipeline: Record<string, unknown>[] = [...req.pipeline];
      const last = pipeline[pipeline.length - 1];
      if (last && typeof last.$limit === "number") {
        pipeline[pipeline.length - 1] = { $limit: Math.min(last.$limit, limits.maxRows) };
      } else {
        pipeline.push({ $limit: limits.maxRows });
      }
      const client = getClientForWorkspace(workspaceId, uri, ssl);
      const started = Date.now();
      const docs = await client
        .db(req.db)
        .collection(req.collection)
        .aggregate(pipeline, { maxTimeMS: limits.timeoutMs })
        .toArray();
      const duration_ms = Date.now() - started;
      const documents = serialize(docs) as Record<string, unknown>[];
      assertResultBytes(resultBytes(documents), limits.maxBytes);
      return { query_id: randomUUID(), duration_ms, count: documents.length, documents };
    },
    (r) => `${r.count} docs`,
  );
}
