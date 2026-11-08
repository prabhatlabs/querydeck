import { evalSqlOperation, logBlocked } from "@dbhub/core";
import { listSchemas, listTables, describeTable, executeQuery, getClientForWorkspace, insertRecord, updateRecord, deleteRecord, classifySql } from "@dbhub/sql";
import { db, type AgentCtx, boundWorkspace, rateCheck, sqlPolicy } from "./context.js";

export const sqlTools = {
  async list_schemas(ctx: AgentCtx, args: { workspace: string }) {
    rateCheck(ctx.agent);
    const { w, uri } = boundWorkspace(ctx.agent, args.workspace);
    if (w.engine !== "postgres") throw new Error("workspace is not postgres");
    const p = sqlPolicy(ctx.agent, args.workspace);
    const ev = evalSqlOperation(p, "read");
    if (!ev.allowed) { logBlocked(db, ctx.agent.id, args.workspace, "sql:list_schemas", `read denied by policy (${ev.rule})`); throw Object.assign(new Error("read denied by policy"), { code: "POLICY_DENIED" }); }
    return JSON.stringify(await listSchemas(getClientForWorkspace(args.workspace, uri)));
  },
  async list_tables(ctx: AgentCtx, args: { workspace: string; schema?: string }) {
    rateCheck(ctx.agent);
    const { uri } = boundWorkspace(ctx.agent, args.workspace);
    return JSON.stringify(await listTables(getClientForWorkspace(args.workspace, uri), args.schema));
  },
  async describe_table(ctx: AgentCtx, args: { workspace: string; schema: string; table: string }) {
    rateCheck(ctx.agent);
    const { uri } = boundWorkspace(ctx.agent, args.workspace);
    return JSON.stringify(await describeTable(getClientForWorkspace(args.workspace, uri), args.schema, args.table));
  },
  async query(ctx: AgentCtx, args: { workspace: string; sql: string }) {
    rateCheck(ctx.agent);
    const { uri } = boundWorkspace(ctx.agent, args.workspace);
    const { types, writes, tables } = classifySql(args.sql);
    const p = sqlPolicy(ctx.agent, args.workspace);
    const op = writes ? (types.includes("drop") ? "ddl" : types[0] === "insert" ? "insert" : types[0] === "update" ? "update" : "delete") : "read";
    const ev = evalSqlOperation(p, op as any, tables[0] ? { table: tables[0] } : undefined);
    if (!ev.allowed) {
      logBlocked(db, ctx.agent.id, args.workspace, `sql:query ${args.sql.slice(0, 200)}`, `${op} denied by policy (${ev.rule})`);
      throw Object.assign(new Error(`${op} denied by agent policy`), { code: "POLICY_DENIED" });
    }
    const res = await executeQuery(db, { workspaceId: args.workspace, connectionUri: uri, sql: args.sql, actorType: "agent", actorId: ctx.agent.id });
    return JSON.stringify(res);
  },
  async insert_record(ctx: AgentCtx, args: { workspace: string; schema: string; table: string; record: Record<string, unknown> }) {
    rateCheck(ctx.agent);
    const { uri } = boundWorkspace(ctx.agent, args.workspace);
    const p = sqlPolicy(ctx.agent, args.workspace);
    const ev = evalSqlOperation(p, "insert", { schema: args.schema, table: args.table });
    if (!ev.allowed) { logBlocked(db, ctx.agent.id, args.workspace, `sql:insert ${args.schema}.${args.table}`, `insert denied (${ev.rule})`); throw Object.assign(new Error("insert denied by policy"), { code: "POLICY_DENIED" }); }
    return JSON.stringify(await insertRecord(db, { workspaceId: args.workspace, uri, schema: args.schema, table: args.table, record: args.record, actorType: "agent", actorId: ctx.agent.id }));
  },
  async update_record(ctx: AgentCtx, args: { workspace: string; schema: string; table: string; set: Record<string, unknown>; where: Record<string, unknown> }) {
    rateCheck(ctx.agent);
    const { uri } = boundWorkspace(ctx.agent, args.workspace);
    const p = sqlPolicy(ctx.agent, args.workspace);
    const ev = evalSqlOperation(p, "update", { schema: args.schema, table: args.table });
    if (!ev.allowed) { logBlocked(db, ctx.agent.id, args.workspace, `sql:update ${args.schema}.${args.table}`, `update denied (${ev.rule})`); throw Object.assign(new Error("update denied by policy"), { code: "POLICY_DENIED" }); }
    return JSON.stringify(await updateRecord(db, { workspaceId: args.workspace, uri, schema: args.schema, table: args.table, set: args.set, where: args.where, actorType: "agent", actorId: ctx.agent.id }));
  },
  async delete_record(ctx: AgentCtx, args: { workspace: string; schema: string; table: string; where: Record<string, unknown> }) {
    rateCheck(ctx.agent);
    const { uri } = boundWorkspace(ctx.agent, args.workspace);
    const p = sqlPolicy(ctx.agent, args.workspace);
    const ev = evalSqlOperation(p, "delete", { schema: args.schema, table: args.table });
    if (!ev.allowed) { logBlocked(db, ctx.agent.id, args.workspace, `sql:delete ${args.schema}.${args.table}`, `delete denied (${ev.rule})`); throw Object.assign(new Error("delete denied by policy"), { code: "POLICY_DENIED" }); }
    return JSON.stringify(await deleteRecord(db, { workspaceId: args.workspace, uri, schema: args.schema, table: args.table, where: args.where, actorType: "agent", actorId: ctx.agent.id }));
  },
};
