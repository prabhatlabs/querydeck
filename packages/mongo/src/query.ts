// Mongo query execution (spec §8.3, §9.4). Human/agent parity via same pipeline + log.
import { randomUUID } from "node:crypto";
import { LIMITS, clampPageSize, type openDb, logQuery } from "@dbhub/core";
import { getMongoClientForWorkspace } from "./client.js";
import { validatePipeline, validateFilter, isBroadFilter } from "./validate.js";

export interface FindRequest {
  db: string;
  collection: string;
  filter?: Record<string, unknown>;
  projection?: Record<string, unknown>;
  sort?: Record<string, 1 | -1>;
  limit?: number;
  skip?: number;
}

function serialize(doc: any): any {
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
  const limit = Math.min(clampPageSize(opts.req.limit ?? 50), LIMITS.MAX_ROWS);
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
    if (err.code) throw err; // already logged as blocked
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

// Human writes (agents blocked — Phase 4 adds policy). Broad-filter deletes/updates are refused.
export async function writeDocs(
  db: ReturnType<typeof openDb>,
  opts: {
    workspaceId: string; uri: string; actorType: "human" | "agent"; actorId: string;
    op: "insert" | "update" | "delete";
    req: { db: string; collection: string; filter?: Record<string, unknown>; document?: unknown; update?: unknown; many?: boolean };
  },
) {
  const started = Date.now();
  const label = `mongo:${opts.op} ${opts.req.db}.${opts.req.collection}`;
  if (opts.actorType === "agent") {
    logQuery(db, { duration_ms: Date.now() - started, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: label, policy_decision: "blocked", status: "blocked", summary: "agent write blocked in Phase 2" });
    throw Object.assign(new Error("agent write blocked in Phase 2 (writes land in Phase 4)"), { code: "AGENT_WRITE_BLOCKED" });
  }
  const filter = (opts.req.filter as Record<string, unknown>) ?? {};
  const fc = validateFilter(filter);
  if (!fc.ok) throw Object.assign(new Error(fc.reason), { code: "MONGO_FILTER_BLOCKED" });
  if ((opts.op === "update" || opts.op === "delete") && isBroadFilter(filter)) {
    logQuery(db, { duration_ms: Date.now() - started, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: label, policy_decision: "blocked", status: "blocked", summary: "broad filter refused" });
    throw Object.assign(new Error(`refusing ${opts.op} with empty filter — would affect every document`), { code: "BROAD_FILTER" });
  }
  const client = getMongoClientForWorkspace(opts.workspaceId, opts.uri);
  const col = client.db(opts.req.db).collection(opts.req.collection);
  let summary = "";
  let result: unknown;
  if (opts.op === "insert") {
    result = await col.insertOne(opts.req.document as any);
    summary = `inserted ${(result as any).insertedId}`;
  } else if (opts.op === "update") {
    result = await col.updateMany(filter, opts.req.update as any);
    summary = `matched ${(result as any).matchedCount} modified ${(result as any).modifiedCount}`;
  } else {
    result = await col.deleteMany(filter);
    summary = `deleted ${(result as any).deletedCount}`;
  }
  const duration_ms = Date.now() - started;
  logQuery(db, { duration_ms, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `${label} ${JSON.stringify(filter).slice(0, 200)}`, policy_decision: "allowed", status: "success", summary });
  return { duration_ms, summary, result: serialize(result) };
}
