// Mongo reads (spec §8.3, §9.4). Human/agent parity via same pipeline + log.
import { randomUUID } from "node:crypto";
import { LIMITS, clampPageSize, type openDb, logQuery } from "@dbhub/core";
import { getMongoClientForWorkspace } from "../connection/pool.js";
import { validatePipeline, validateFilter } from "../validation/pipeline.js";

export interface FindRequest {
  db: string;
  collection: string;
  filter?: Record<string, unknown>;
  projection?: Record<string, unknown>;
  sort?: Record<string, 1 | -1>;
  limit?: number;
  skip?: number;
}

export function serialize(doc: any): any {
  return JSON.parse(JSON.stringify(doc));
}

export async function findDocs(
  db: ReturnType<typeof openDb>,
  opts: { workspaceId: string; uri: string; req: FindRequest; actorType: "human" | "agent"; actorId: string },
) {
  const started = Date.now();
  const { db: dbName, collection } = opts.req;
  const filter = opts.req.filter ?? {};
  const check = validateFilter(filter);
  if (!check.ok) {
    logQuery(db, { duration_ms: Date.now() - started, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `mongo:find ${dbName}.${collection} ${JSON.stringify(filter).slice(0, 200)}`, policy_decision: "blocked", status: "blocked", summary: check.reason ?? "filter blocked" });
    throw Object.assign(new Error(check.reason), { code: "MONGO_FILTER_BLOCKED" });
  }
  const limit = Math.min(clampPageSize(opts.req.limit ?? 100), LIMITS.MAX_ROWS);
  const skip = Math.max(0, opts.req.skip ?? 0);
  const client = getMongoClientForWorkspace(opts.workspaceId, opts.uri);
  try {
    const col = client.db(dbName).collection(collection);
    const [docs, total] = await Promise.all([
      col.find(filter, { projection: opts.req.projection as any, sort: opts.req.sort as any, limit, skip }).toArray(),
      col.countDocuments(filter),
    ]);
    const duration_ms = Date.now() - started;
    const rows = serialize(docs);
    const byteSize = Buffer.byteLength(JSON.stringify(rows), "utf8");
    if (byteSize > LIMITS.MAX_RESULT_BYTES) {
      logQuery(db, { duration_ms, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `mongo:find ${dbName}.${collection}`, policy_decision: "blocked", status: "failure", summary: `result ${byteSize} bytes exceeds limit` });
      throw new Error(`result exceeds ${LIMITS.MAX_RESULT_BYTES} bytes limit`);
    }
    logQuery(db, { duration_ms, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `mongo:find ${dbName}.${collection} ${JSON.stringify(filter).slice(0, 200)}`, policy_decision: "allowed", status: "success", summary: `${rows.length}/${total} docs` });
    return { query_id: randomUUID(), duration_ms, total, count: rows.length, limit, skip, documents: rows };
  } catch (err: any) {
    if ((err as any).code) throw err;
    logQuery(db, { duration_ms: Date.now() - started, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `mongo:find ${dbName}.${collection}`, policy_decision: "allowed", status: "failure", summary: String(err?.message ?? err).slice(0, 200) });
    throw err;
  }
}

export async function countDocs(
  db: ReturnType<typeof openDb>,
  opts: { workspaceId: string; uri: string; req: { db: string; collection: string; filter?: Record<string, unknown> }; actorType: "human" | "agent"; actorId: string },
) {
  const started = Date.now();
  const filter = opts.req.filter ?? {};
  const check = validateFilter(filter);
  if (!check.ok) throw Object.assign(new Error(check.reason), { code: "MONGO_FILTER_BLOCKED" });
  const client = getMongoClientForWorkspace(opts.workspaceId, opts.uri);
  const count = await client.db(opts.req.db).collection(opts.req.collection).countDocuments(filter);
  logQuery(db, { duration_ms: Date.now() - started, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `mongo:count ${opts.req.db}.${opts.req.collection}`, policy_decision: "allowed", status: "success", summary: `${count} docs` });
  return { count };
}

export async function aggregateDocs(
  db: ReturnType<typeof openDb>,
  opts: { workspaceId: string; uri: string; req: { db: string; collection: string; pipeline: Record<string, unknown>[] }; actorType: "human" | "agent"; actorId: string },
) {
  const started = Date.now();
  const check = validatePipeline(opts.req.pipeline);
  if (!check.ok) {
    logQuery(db, { duration_ms: Date.now() - started, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `mongo:aggregate ${opts.req.db}.${opts.req.collection}`, policy_decision: "blocked", status: "blocked", summary: check.reason ?? "pipeline blocked" });
    throw Object.assign(new Error(check.reason), { code: "MONGO_PIPELINE_BLOCKED" });
  }
  const client = getMongoClientForWorkspace(opts.workspaceId, opts.uri);
  try {
    const rows = serialize(await client.db(opts.req.db).collection(opts.req.collection).aggregate(opts.req.pipeline as any).toArray());
    const capped = rows.slice(0, LIMITS.MAX_ROWS);
    const byteSize = Buffer.byteLength(JSON.stringify(capped), "utf8");
    if (byteSize > LIMITS.MAX_RESULT_BYTES) throw new Error(`result exceeds ${LIMITS.MAX_RESULT_BYTES} bytes limit`);
    const duration_ms = Date.now() - started;
    logQuery(db, { duration_ms, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `mongo:aggregate ${opts.req.db}.${opts.req.collection}`, policy_decision: "allowed", status: "success", summary: `${capped.length} docs` });
    return { query_id: randomUUID(), duration_ms, count: capped.length, documents: capped };
  } catch (err: any) {
    logQuery(db, { duration_ms: Date.now() - started, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `mongo:aggregate ${opts.req.db}.${opts.req.collection}`, policy_decision: "allowed", status: "failure", summary: String(err?.message ?? err).slice(0, 200) });
    throw err;
  }
}
