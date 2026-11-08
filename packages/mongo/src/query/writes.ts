import type { MongoWriteOp } from "@dbhub/types";
import type { openDb } from "@dbhub/core";
import { logQuery } from "@dbhub/core";
import { getMongoClientForWorkspace } from "../connection/pool.js";
import { validateFilter, isBroadFilter } from "../validation/pipeline.js";
import { serialize } from "./executor.js";

export async function writeDocs(
  db: ReturnType<typeof openDb>,
  opts: {
    workspaceId: string; uri: string; actorType: "human" | "agent"; actorId: string;
    op: MongoWriteOp;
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
