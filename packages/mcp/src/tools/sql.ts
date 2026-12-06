// SQL MCP tools — thin adapters over @querydeck/sql services (same functions the REST
// controllers call). Binding, rate limit, policy, limits and audit logging are
// enforced inside the services for every caller.
import {
  listSchemas,
  listTables,
  describeTable,
  executeQuery,
  insertRecord,
  updateRecord,
  deleteRecord,
  resumeSqlResult,
} from "@querydeck/sql";
import { db, actorOf, type AgentCtx } from "./context.js";

export const sqlTools = {
  async list_schemas(ctx: AgentCtx, args: { workspace: string }) {
    return JSON.stringify(await listSchemas(db, actorOf(ctx), args.workspace));
  },
  async list_tables(ctx: AgentCtx, args: { workspace: string; schema?: string }) {
    return JSON.stringify(await listTables(db, actorOf(ctx), args.workspace, args.schema));
  },
  async describe_table(ctx: AgentCtx, args: { workspace: string; schema: string; table: string }) {
    return JSON.stringify(await describeTable(db, actorOf(ctx), args.workspace, args.schema, args.table));
  },
  async query(ctx: AgentCtx, args: { workspace: string; sql: string; params?: unknown[] }) {
    return JSON.stringify(await executeQuery(db, actorOf(ctx), args.workspace, args.sql, args.params));
  },
  async resume(ctx: AgentCtx, args: { workspace: string; queryId: string; offset?: number; limit?: number }) {
    return JSON.stringify(resumeSqlResult(db, actorOf(ctx), args.workspace, args.queryId, args.offset, args.limit));
  },
  async insert_record(
    ctx: AgentCtx,
    args: { workspace: string; schema: string; table: string; record: Record<string, unknown> },
  ) {
    return JSON.stringify(
      await insertRecord(db, actorOf(ctx), args.workspace, {
        schema: args.schema,
        table: args.table,
        record: args.record,
      }),
    );
  },
  async update_record(
    ctx: AgentCtx,
    args: {
      workspace: string;
      schema: string;
      table: string;
      set: Record<string, unknown>;
      where: Record<string, unknown>;
    },
  ) {
    return JSON.stringify(
      await updateRecord(db, actorOf(ctx), args.workspace, {
        schema: args.schema,
        table: args.table,
        set: args.set,
        where: args.where,
      }),
    );
  },
  async delete_record(
    ctx: AgentCtx,
    args: { workspace: string; schema: string; table: string; where: Record<string, unknown> },
  ) {
    return JSON.stringify(
      await deleteRecord(db, actorOf(ctx), args.workspace, {
        schema: args.schema,
        table: args.table,
        where: args.where,
      }),
    );
  },
};
