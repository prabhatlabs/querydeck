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
  createTable,
  dropTable,
  addColumn,
  editColumn,
  dropColumn,
  createIndex,
  dropIndex,
  truncateTable,
  renameTable,
  createSchema,
  dropSchema,
  createView,
  addForeignKey,
  dropConstraint,
} from "@querydeck/sql";
import type { CreateTableColumnInput } from "@querydeck/types";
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
    return JSON.stringify(
      await resumeSqlResult(db, actorOf(ctx), args.workspace, args.queryId, args.offset, args.limit),
    );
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
  async create_table(
    ctx: AgentCtx,
    args: { workspace: string; schema: string; table: string; columns: CreateTableColumnInput[] },
  ) {
    return JSON.stringify(
      await createTable(db, actorOf(ctx), args.workspace, {
        schema: args.schema,
        table: args.table,
        columns: args.columns,
      }),
    );
  },
  async drop_table(ctx: AgentCtx, args: { workspace: string; schema: string; table: string; kind?: "table" | "view" }) {
    return JSON.stringify(
      await dropTable(db, actorOf(ctx), args.workspace, {
        schema: args.schema,
        table: args.table,
        kind: args.kind,
      }),
    );
  },
  async add_column(
    ctx: AgentCtx,
    args: {
      workspace: string;
      schema: string;
      table: string;
      column: string;
      dataType: string;
      nullable?: boolean;
      defaultValue?: string | null;
    },
  ) {
    return JSON.stringify(
      await addColumn(db, actorOf(ctx), args.workspace, {
        schema: args.schema,
        table: args.table,
        column: args.column,
        dataType: args.dataType,
        nullable: args.nullable,
        defaultValue: args.defaultValue,
      }),
    );
  },
  async edit_column(
    ctx: AgentCtx,
    args: {
      workspace: string;
      schema: string;
      table: string;
      from: string;
      to?: string;
      dataType?: string;
      nullable?: boolean;
      defaultValue?: string | null;
    },
  ) {
    return JSON.stringify(
      await editColumn(db, actorOf(ctx), args.workspace, {
        schema: args.schema,
        table: args.table,
        from: args.from,
        to: args.to,
        dataType: args.dataType,
        nullable: args.nullable,
        defaultValue: args.defaultValue,
      }),
    );
  },
  async drop_column(ctx: AgentCtx, args: { workspace: string; schema: string; table: string; column: string }) {
    return JSON.stringify(
      await dropColumn(db, actorOf(ctx), args.workspace, {
        schema: args.schema,
        table: args.table,
        column: args.column,
      }),
    );
  },
  async create_index(
    ctx: AgentCtx,
    args: { workspace: string; schema: string; table: string; name: string; columns: string[]; unique?: boolean },
  ) {
    return JSON.stringify(
      await createIndex(db, actorOf(ctx), args.workspace, {
        schema: args.schema,
        table: args.table,
        name: args.name,
        columns: args.columns,
        unique: args.unique,
      }),
    );
  },
  async drop_index(ctx: AgentCtx, args: { workspace: string; schema: string; name: string }) {
    return JSON.stringify(await dropIndex(db, actorOf(ctx), args.workspace, { schema: args.schema, name: args.name }));
  },
  async truncate_table(
    ctx: AgentCtx,
    args: { workspace: string; schema: string; table: string; restartIdentity?: boolean },
  ) {
    return JSON.stringify(
      await truncateTable(db, actorOf(ctx), args.workspace, {
        schema: args.schema,
        table: args.table,
        restartIdentity: args.restartIdentity,
      }),
    );
  },
  async rename_table(ctx: AgentCtx, args: { workspace: string; schema: string; table: string; newName: string }) {
    return JSON.stringify(
      await renameTable(db, actorOf(ctx), args.workspace, {
        schema: args.schema,
        table: args.table,
        newName: args.newName,
      }),
    );
  },
  async create_schema(ctx: AgentCtx, args: { workspace: string; schema: string }) {
    return JSON.stringify(await createSchema(db, actorOf(ctx), args.workspace, { schema: args.schema }));
  },
  async drop_schema(ctx: AgentCtx, args: { workspace: string; schema: string }) {
    return JSON.stringify(await dropSchema(db, actorOf(ctx), args.workspace, { schema: args.schema }));
  },
  async create_view(ctx: AgentCtx, args: { workspace: string; schema: string; name: string; sql: string }) {
    return JSON.stringify(
      await createView(db, actorOf(ctx), args.workspace, { schema: args.schema, name: args.name, sql: args.sql }),
    );
  },
  async add_foreign_key(
    ctx: AgentCtx,
    args: {
      workspace: string;
      schema: string;
      table: string;
      name: string;
      column: string;
      refSchema: string;
      refTable: string;
      refColumn: string;
    },
  ) {
    return JSON.stringify(
      await addForeignKey(db, actorOf(ctx), args.workspace, {
        schema: args.schema,
        table: args.table,
        name: args.name,
        column: args.column,
        refSchema: args.refSchema,
        refTable: args.refTable,
        refColumn: args.refColumn,
      }),
    );
  },
  async drop_constraint(ctx: AgentCtx, args: { workspace: string; schema: string; table: string; name: string }) {
    return JSON.stringify(
      await dropConstraint(db, actorOf(ctx), args.workspace, {
        schema: args.schema,
        table: args.table,
        name: args.name,
      }),
    );
  },
};
