// Structured SQL writes (spec §7.2 Phase 4) through the shared pipeline: policy gate
// per operation+table, parameterized values, shared identifier quoting, effective
// row/byte/time caps on RETURNING *, ONE audit log entry. REST never exposes these;
// MCP tools call them with the agent actor — same code path, same guarantees.
import {
  QueryDeckError,
  assertResultBytes,
  guardSql,
  resolveWorkspaceForEngine,
  resultBytes,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, SqlOperation, WriteResult } from "@querydeck/types";
import { quoteIdentifier } from "../ident.js";
import { getClientForWorkspace } from "../connection/pool.js";
import { runSql } from "../query/run.js";

interface WriteTarget {
  schema: string;
  table: string;
}

async function runWrite(
  db: Db,
  actor: Actor,
  workspaceId: string,
  op: SqlOperation,
  target: WriteTarget,
  build: () => { sql: string; params: unknown[] },
  verb: string,
): Promise<WriteResult> {
  const label = `sql:${verb} ${target.schema}.${target.table}`;
  return withQueryLog(
    db,
    { actor, workspaceId, operation: label },
    async () => {
      const limits = guardSql(db, actor, workspaceId, [{ op, schema: target.schema, table: target.table }]);
      const { sql, params } = build();
      // Resolve (and decrypt) only AFTER binding+policy pass.
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const client = getClientForWorkspace(workspaceId, uri, ssl);
      const started = Date.now();
      const rows = await runSql(client, limits.timeoutMs, sql, params);
      const duration_ms = Date.now() - started;
      const capped = rows.slice(0, limits.maxRows);
      assertResultBytes(resultBytes(capped), limits.maxBytes);
      const summary = `${verb} ${rows.length} row(s)`;
      return { duration_ms, summary, result: capped };
    },
    (res) => res.summary,
  );
}

function columnsOf(record: Record<string, unknown>, what: string): string[] {
  const cols = Object.keys(record);
  if (cols.length === 0) throw new QueryDeckError(`${what} must have at least one field`, "INVALID_WRITE", 400);
  return cols;
}

export async function insertRecord(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: WriteTarget & { record: Record<string, unknown> },
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "insert",
    req,
    () => {
      const cols = columnsOf(req.record, "record");
      const colList = cols.map(quoteIdentifier).join(", ");
      const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
      return {
        sql: `INSERT INTO ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)} (${colList}) VALUES (${placeholders}) RETURNING *`,
        params: cols.map((c) => req.record[c]),
      };
    },
    "insert",
  );
}

export async function updateRecord(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: WriteTarget & { set: Record<string, unknown>; where: Record<string, unknown> },
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "update",
    req,
    () => {
      const setCols = columnsOf(req.set, "set");
      const whereCols = columnsOf(req.where, "where (refusing update without WHERE — would touch every row)");
      const setSql = setCols.map((c, i) => `${quoteIdentifier(c)} = $${i + 1}`).join(", ");
      const whereSql = whereCols.map((c, i) => `${quoteIdentifier(c)} = $${setCols.length + i + 1}`).join(" AND ");
      return {
        sql: `UPDATE ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)} SET ${setSql} WHERE ${whereSql} RETURNING *`,
        params: [...setCols.map((c) => req.set[c]), ...whereCols.map((c) => req.where[c])],
      };
    },
    "update",
  );
}

export async function deleteRecord(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: WriteTarget & { where: Record<string, unknown> },
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "delete",
    req,
    () => {
      const whereCols = columnsOf(req.where, "where (refusing delete without WHERE — would remove every row)");
      const whereSql = whereCols.map((c, i) => `${quoteIdentifier(c)} = $${i + 1}`).join(" AND ");
      return {
        sql: `DELETE FROM ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)} WHERE ${whereSql} RETURNING *`,
        params: whereCols.map((c) => req.where[c]),
      };
    },
    "delete",
  );
}

export async function addColumn(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: {
    schema: string;
    table: string;
    column: string;
    dataType: string;
    nullable?: boolean;
    defaultValue?: string | null;
  },
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema, table: req.table },
    () => {
      const nullable = req.nullable === false ? " NOT NULL" : "";
      const def = req.defaultValue ? ` DEFAULT ${req.defaultValue}` : "";
      return {
        sql: `ALTER TABLE ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)} ADD COLUMN ${quoteIdentifier(req.column)} ${req.dataType}${nullable}${def}`,
        params: [],
      };
    },
    "add_column",
  );
}

export async function renameColumn(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: { schema: string; table: string; from: string; to: string },
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema, table: req.table },
    () => {
      return {
        sql: `ALTER TABLE ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)} RENAME COLUMN ${quoteIdentifier(req.from)} TO ${quoteIdentifier(req.to)}`,
        params: [],
      };
    },
    "rename_column",
  );
}
