// SQL controllers (spec §7, §12.1). THIN over @querydeck/sql services — the services run
// the full pipeline (workspace/engine resolution, policy, limits, logging) for humans
// and agents alike. Errors are QueryDeckErrors mapped by app.onError.
import type { Context } from "hono";
import { HUMAN_ACTOR, openDb, parseConnectionUri, resolveWorkspaceForEngine, QueryDeckError } from "@querydeck/core";
import {
  listSchemas,
  listTables,
  describeTable,
  executeQuery,
  explainQuery,
  readTablePage,
  exportTable,
  generatePgReadOnlyRole,
  generatePgWriteRole,
  insertRecord,
  updateRecord,
  deleteRecord,
  addColumn,
  renameColumn,
  describeSchemaGraph,
} from "@querydeck/sql";
import {
  SqlQuerySchema,
  DataQuerySchema,
  SqlExportQuerySchema,
  WorkspaceQuerySchema,
  SqlTablesQuerySchema,
  SqlDescribeQuerySchema,
  RoleScriptQuerySchema,
  SqlWriteSchema,
  SqlAddColumnSchema,
  SqlRenameColumnSchema,
  SqlSchemaGraphQuerySchema,
} from "@querydeck/types/zod";
import { parseBody, parseQuery } from "../http.js";

const db = openDb();

export async function listSchemasHandler(c: Context) {
  const { workspace } = parseQuery(c, WorkspaceQuerySchema);
  return c.json(await listSchemas(db, HUMAN_ACTOR, workspace));
}

export async function listTablesHandler(c: Context) {
  const { workspace, schema } = parseQuery(c, SqlTablesQuerySchema);
  return c.json(await listTables(db, HUMAN_ACTOR, workspace, schema));
}

export async function describeTableHandler(c: Context) {
  const { workspace, schema, table } = parseQuery(c, SqlDescribeQuerySchema);
  return c.json(await describeTable(db, HUMAN_ACTOR, workspace, schema, table));
}

export async function readDataHandler(c: Context) {
  const q = parseQuery(c, DataQuerySchema);
  return c.json(await readTablePage(db, HUMAN_ACTOR, q.workspace, q));
}

export async function runQueryHandler(c: Context) {
  const body = await parseBody(c, SqlQuerySchema);
  const res = body.explain
    ? await explainQuery(db, HUMAN_ACTOR, body.workspace, body.sql)
    : await executeQuery(db, HUMAN_ACTOR, body.workspace, body.sql);
  return c.json(res);
}

export async function exportDataHandler(c: Context) {
  const q = parseQuery(c, SqlExportQuerySchema);
  const payload = await exportTable(db, HUMAN_ACTOR, q.workspace, q);
  c.header("Content-Type", payload.contentType);
  c.header("Content-Disposition", `attachment; filename="${payload.filename}"`);
  if (payload.truncated) c.header("X-QueryDeck-Truncated", "true");
  return c.body(payload.body);
}

export async function sqlWriteHandler(c: Context) {
  const body = await parseBody(c, SqlWriteSchema);
  const { workspace, op, schema, table } = body;
  if (op === "insert") {
    if (!body.record) throw new QueryDeckError("record is required for insert", "INVALID_WRITE", 400);
    return c.json(
      await insertRecord(db, HUMAN_ACTOR, workspace, { schema, table, record: body.record as Record<string, unknown> }),
    );
  }
  if (op === "update") {
    if (!body.set || !body.where)
      throw new QueryDeckError("set and where are required for update", "INVALID_WRITE", 400);
    return c.json(
      await updateRecord(db, HUMAN_ACTOR, workspace, {
        schema,
        table,
        set: body.set as Record<string, unknown>,
        where: body.where as Record<string, unknown>,
      }),
    );
  }
  if (!body.where) throw new QueryDeckError("where is required for delete", "INVALID_WRITE", 400);
  return c.json(
    await deleteRecord(db, HUMAN_ACTOR, workspace, { schema, table, where: body.where as Record<string, unknown> }),
  );
}

export async function addColumnHandler(c: Context) {
  const body = await parseBody(c, SqlAddColumnSchema);
  return c.json(
    await addColumn(db, HUMAN_ACTOR, body.workspace, {
      schema: body.schema,
      table: body.table,
      column: body.column,
      dataType: body.dataType,
      nullable: body.nullable,
      defaultValue: body.defaultValue ?? null,
    }),
  );
}

export async function renameColumnHandler(c: Context) {
  const body = await parseBody(c, SqlRenameColumnSchema);
  return c.json(
    await renameColumn(db, HUMAN_ACTOR, body.workspace, {
      schema: body.schema,
      table: body.table,
      from: body.from,
      to: body.to,
    }),
  );
}

export async function schemaGraphHandler(c: Context) {
  const { workspace, schema } = parseQuery(c, SqlSchemaGraphQuerySchema);
  return c.json(await describeSchemaGraph(db, HUMAN_ACTOR, workspace, schema));
}

// Database-native enforcement helper (spec §10): generates a restricted-role script
// for the user to run with their OWN admin credentials — QueryDeck never executes it.
export async function roleScriptHandler(c: Context) {
  const q = parseQuery(c, RoleScriptQuerySchema);
  const { uri } = resolveWorkspaceForEngine(db, q.workspace, "postgres");
  const dbName = parseConnectionUri(uri).database || "postgres";
  const script =
    q.mode === "write"
      ? generatePgWriteRole(q.role, dbName, q.schema)
      : generatePgReadOnlyRole(q.role, dbName, q.schema);
  return c.json({ script });
}
