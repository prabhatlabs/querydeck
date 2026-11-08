import type { MongoWriteOp } from "@dbhub/types";
import { evalMongoOperation, logBlocked, type AgentPublic } from "@dbhub/core";
import { listDatabases, listCollections, describeCollection, findDocs, countDocs, aggregateDocs } from "@dbhub/mongo";
import { db, type AgentCtx, boundWorkspace, rateCheck, mongoPolicy } from "./context.js";

export const mongoTools = {
  async list_databases(ctx: AgentCtx, args: { workspace: string }) {
    rateCheck(ctx.agent);
    const { w, uri } = boundWorkspace(ctx.agent, args.workspace);
    if (w.engine !== "mongodb") throw new Error("workspace is not mongodb");
    return JSON.stringify(await listDatabases(args.workspace, uri));
  },
  async list_collections(ctx: AgentCtx, args: { workspace: string; db: string }) {
    rateCheck(ctx.agent);
    const { uri } = boundWorkspace(ctx.agent, args.workspace);
    return JSON.stringify(await listCollections(args.workspace, uri, args.db));
  },
  async describe_collection(ctx: AgentCtx, args: { workspace: string; db: string; collection: string }) {
    rateCheck(ctx.agent);
    const { uri } = boundWorkspace(ctx.agent, args.workspace);
    return JSON.stringify(await describeCollection(args.workspace, uri, args.db, args.collection));
  },
  async find(ctx: AgentCtx, args: { workspace: string; db: string; collection: string; filter?: Record<string, unknown>; projection?: Record<string, unknown>; sort?: Record<string, 1 | -1>; limit?: number; skip?: number }) {
    rateCheck(ctx.agent);
    const { uri } = boundWorkspace(ctx.agent, args.workspace);
    const p = mongoPolicy(ctx.agent, args.workspace);
    const ev = evalMongoOperation(p, "find", { db: args.db, collection: args.collection });
    if (!ev.allowed) { logBlocked(db, ctx.agent.id, args.workspace, `mongo:find ${args.db}.${args.collection}`, `find denied (${ev.rule})`); throw Object.assign(new Error("find denied by policy"), { code: "POLICY_DENIED" }); }
    return JSON.stringify(await findDocs(db, { workspaceId: args.workspace, uri, req: args, actorType: "agent", actorId: ctx.agent.id }));
  },
  async count(ctx: AgentCtx, args: { workspace: string; db: string; collection: string; filter?: Record<string, unknown> }) {
    rateCheck(ctx.agent);
    const { uri } = boundWorkspace(ctx.agent, args.workspace);
    return JSON.stringify(await countDocs(db, { workspaceId: args.workspace, uri, req: args, actorType: "agent", actorId: ctx.agent.id }));
  },
  async aggregate(ctx: AgentCtx, args: { workspace: string; db: string; collection: string; pipeline: Record<string, unknown>[] }) {
    rateCheck(ctx.agent);
    const { uri } = boundWorkspace(ctx.agent, args.workspace);
    const p = mongoPolicy(ctx.agent, args.workspace);
    const ev = evalMongoOperation(p, "aggregate", { db: args.db, collection: args.collection });
    if (!ev.allowed) { logBlocked(db, ctx.agent.id, args.workspace, `mongo:aggregate ${args.db}.${args.collection}`, `aggregate denied (${ev.rule})`); throw Object.assign(new Error("aggregate denied by policy"), { code: "POLICY_DENIED" }); }
    return JSON.stringify(await aggregateDocs(db, { workspaceId: args.workspace, uri, req: args, actorType: "agent", actorId: ctx.agent.id }));
  },
  async write(ctx: AgentCtx, args: { workspace: string; op: MongoWriteOp; db: string; collection: string; filter?: Record<string, unknown>; document?: unknown; update?: unknown }) {
    rateCheck(ctx.agent);
    const { uri } = boundWorkspace(ctx.agent, args.workspace);
    const p = mongoPolicy(ctx.agent, args.workspace);
    const ev = evalMongoOperation(p, args.op as any, { db: args.db, collection: args.collection });
    if (!ev.allowed) { logBlocked(db, ctx.agent.id, args.workspace, `mongo:${args.op} ${args.db}.${args.collection}`, `${args.op} denied (${ev.rule})`); throw Object.assign(new Error(`${args.op} denied by policy`), { code: "POLICY_DENIED" }); }
    return (await writeDocsCompat(ctx.agent, args.workspace, uri, args)).toString();
  },
};

async function writeDocsCompat(agent: AgentPublic, workspaceId: string, uri: string, args: any): Promise<string> {
  const { getMongoClientForWorkspace } = await import("@dbhub/mongo");
  const client = getMongoClientForWorkspace(workspaceId, uri);
  const col = client.db(args.db).collection(args.collection);
  let r: any;
  if (args.op === "insert") r = await col.insertOne(args.document);
  else if (args.op === "update") r = await col.updateMany(args.filter ?? {}, args.update);
  else r = await col.deleteMany(args.filter ?? {});
  const { logQuery } = await import("@dbhub/core");
  logQuery(db, { actor_type: "agent", actor_id: agent.id, workspace_id: workspaceId, operation: `mongo:${args.op} ${args.db}.${args.collection}`, policy_decision: "allowed", status: "success", summary: JSON.stringify(r).slice(0, 200) });
  return JSON.stringify({ ok: true, result: JSON.parse(JSON.stringify(r)) });
}
