// Structured SQL writes (v2) through the shared pipeline: policy gate, mandatory/default
// row filters, capped affected rows, RETURNING policy, soft-delete rewrite, masking, ONE
// audit log entry. REST never exposes these; MCP tools call them with the agent actor —
// same code path.
import {
  QueryDeckError,
  assertResultBytes,
  maskRows,
  resolveSqlGuard,
  resolveWorkspaceForEngine,
  resultBytes,
  withQueryLog,
  type Db,
  type ResolvedGuard,
} from "@querydeck/core";
import type {
  Actor,
  CreateTableInput,
  DropTableInput,
  EditColumnInput,
  SqlOperation,
  SqlPolicy,
  WriteResult,
} from "@querydeck/types";
import { quoteIdentifier } from "../ident.js";
import { isDdlAllowed } from "../parser/guard.js";
import { getClientForWorkspace } from "../connection/pool.js";
import { runSql, runSqlBatch } from "../query/run.js";
import { sessionFromPolicy } from "../query/session.js";

interface WriteTarget {
  schema: string;
  table: string;
}

interface BuiltWrite {
  sql: string;
  params: unknown[];
}

function columnsOf(record: Record<string, unknown>, what: string): string[] {
  const cols = Object.keys(record);
  if (cols.length === 0) throw new QueryDeckError(`${what} must have at least one field`, "INVALID_WRITE", 400);
  return cols;
}

function returningClause(columns: string[], mode: "none" | "filtered" | "all", alias?: string): string {
  if (mode === "none") return "";
  // With a join/CTE target (update/delete via _qd_target), bare `RETURNING *`
  // also expands the CTE's columns — leaking the internal `ctid`. Qualify with
  // the target alias so only real table columns are returned.
  if (mode === "all") return alias ? ` RETURNING ${quoteIdentifier(alias)}.*` : " RETURNING *";
  const cols = alias
    ? columns.map((c) => `${quoteIdentifier(alias)}.${quoteIdentifier(c)}`)
    : columns.map(quoteIdentifier);
  return ` RETURNING ${cols.join(", ")}`;
}

function extraPredicates(filters: string[]): string {
  return filters.map((f) => ` AND (${f})`).join("");
}

function rowFilters(policy: SqlPolicy): string[] {
  return [...policy.controls.rows.mandatoryFilters, ...policy.controls.rows.defaultFilters];
}

async function runWrite(
  db: Db,
  actor: Actor,
  workspaceId: string,
  op: SqlOperation,
  target: WriteTarget,
  build: (guard: ResolvedGuard<SqlPolicy>) => BuiltWrite | BuiltWrite[],
  verb: string,
): Promise<WriteResult> {
  const label = `sql:${verb} ${target.schema}.${target.table}`;
  return withQueryLog(
    db,
    { actor, workspaceId, operation: label, target: `${target.schema}.${target.table}` },
    async () => {
      const guard = resolveSqlGuard(db, actor, workspaceId, [{ op, schema: target.schema, table: target.table }]);
      const built = build(guard);
      const statements = Array.isArray(built) ? built : [built];
      if (statements.length === 0) throw new QueryDeckError("No SQL statements to execute", "INVALID_WRITE", 400);
      if (actor.type === "agent" && op === "ddl") {
        for (const statement of statements) {
          if (!isDdlAllowed(guard.policy, statement.sql)) {
            throw QueryDeckError.blocked("this DDL statement is not in the policy allowlist", "DDL_DENIED", 403);
          }
        }
      }
      // Resolve (and decrypt) only AFTER binding+policy pass.
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const client = getClientForWorkspace(workspaceId, uri, ssl);
      const started = Date.now();
      const session = actor.type === "agent" ? sessionFromPolicy(guard.policy) : undefined;
      const rows =
        statements.length === 1
          ? await runSql(client, guard.limits.timeoutMs, statements[0].sql, statements[0].params, session)
          : await runSqlBatch(client, guard.limits.timeoutMs, statements, session);
      const duration_ms = Date.now() - started;
      const capped = rows.slice(0, guard.limits.maxRows);
      // Defense in depth: never surface the internal row-version pointer.
      for (const r of capped) delete (r as Record<string, unknown>).ctid;
      const pii = guard.policy.controls.rows.piiClasses[target.table];
      const visible =
        actor.type === "agent" ? maskRows(capped, guard.policy.controls.fields, target.table, "write", pii) : capped;
      assertResultBytes(resultBytes(visible), guard.limits.maxBytes);
      const summary = `${verb} ${rows.length} row(s)`;
      return { duration_ms, summary, result: visible };
    },
    (res) => res.summary,
  );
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
    (guard) => {
      const cols = columnsOf(req.record, "record");
      const colList = cols.map(quoteIdentifier).join(", ");
      const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
      const returning = returningClause(cols, guard.policy.sql.writes.returning);
      return {
        sql: `INSERT INTO ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)} (${colList}) VALUES (${placeholders})${returning}`,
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
    (guard) => {
      const setCols = columnsOf(req.set, "set");
      const whereCols = columnsOf(req.where, "where (refusing update without WHERE — would touch every row)");
      const q = quoteIdentifier;
      const qualified = `${q(req.schema)}.${q(req.table)}`;
      const setSql = setCols.map((c, i) => `${q(c)} = $${i + 1}`).join(", ");
      const whereSql = whereCols.map((c, i) => `${q(c)} = $${setCols.length + i + 1}`).join(" AND ");
      const params = [...setCols.map((c) => req.set[c]), ...whereCols.map((c) => req.where[c])];
      const limit = guard.policy.sql.writes.maxAffectedRows;
      const returning = returningClause([...setCols, ...whereCols], guard.policy.sql.writes.returning, "t");
      // Cap the affected rows by selecting target ctids first. This keeps a policy
      // mistake from rewriting an unbounded number of rows.
      const sql =
        `WITH _qd_target AS (SELECT ctid FROM ${qualified} WHERE ${whereSql}${extraPredicates(rowFilters(guard.policy))} LIMIT ${limit}) ` +
        `UPDATE ${qualified} AS t SET ${setSql} FROM _qd_target WHERE t.ctid = _qd_target.ctid${returning}`;
      return { sql, params };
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
    (guard) => {
      const whereCols = columnsOf(req.where, "where (refusing delete without WHERE — would remove every row)");
      const q = quoteIdentifier;
      const qualified = `${q(req.schema)}.${q(req.table)}`;
      const whereSql = whereCols.map((c, i) => `${q(c)} = $${i + 1}`).join(" AND ");
      const params = whereCols.map((c) => req.where[c]);
      const limit = guard.policy.sql.writes.maxAffectedRows;
      const returning = returningClause(whereCols, guard.policy.sql.writes.returning, "t");
      const soft = guard.policy.sql.writes.softDeleteField;
      const filters = extraPredicates(rowFilters(guard.policy));
      if (soft) {
        // Soft-delete mode: never issue DELETE; mark the configured field instead.
        const sql =
          `WITH _qd_target AS (SELECT ctid FROM ${qualified} WHERE ${whereSql}${filters} LIMIT ${limit}) ` +
          `UPDATE ${qualified} AS t SET ${q(soft)} = TRUE FROM _qd_target WHERE t.ctid = _qd_target.ctid${returning}`;
        return { sql, params };
      }
      const sql =
        `WITH _qd_target AS (SELECT ctid FROM ${qualified} WHERE ${whereSql}${filters} LIMIT ${limit}) ` +
        `DELETE FROM ${qualified} AS t USING _qd_target WHERE t.ctid = _qd_target.ctid${returning}`;
      return { sql, params };
    },
    "delete",
  );
}

export function buildCreateTableStatements(req: CreateTableInput): BuiltWrite[] {
  if (req.columns.length === 0) {
    throw new QueryDeckError("At least one column is required", "INVALID_WRITE", 400);
  }
  const seen = new Set<string>();
  for (const column of req.columns) {
    if (seen.has(column.name)) {
      throw new QueryDeckError(`duplicate column name: ${column.name}`, "INVALID_WRITE", 400);
    }
    seen.add(column.name);
  }
  const definitions = req.columns.map((column) => {
    const primary = column.primaryKey === true;
    const nullable = primary || column.nullable === false ? " NOT NULL" : "";
    const def = column.defaultValue ? ` DEFAULT ${column.defaultValue}` : "";
    return `${quoteIdentifier(column.name)} ${column.dataType}${nullable}${def}`;
  });
  const primaryKey = req.columns
    .filter((column) => column.primaryKey === true)
    .map((column) => quoteIdentifier(column.name));
  if (primaryKey.length > 0) {
    definitions.push(`PRIMARY KEY (${primaryKey.join(", ")})`);
  }
  return [
    {
      sql: `CREATE TABLE ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)} (${definitions.join(", ")})`,
      params: [],
    },
  ];
}

export async function createTable(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: CreateTableInput,
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema, table: req.table },
    () => buildCreateTableStatements(req),
    "create_table",
  );
}

export function buildDropTableStatements(req: DropTableInput): BuiltWrite[] {
  const object = req.kind === "view" ? "VIEW" : "TABLE";
  return [
    {
      sql: `DROP ${object} ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)}`,
      params: [],
    },
  ];
}

export async function dropTable(db: Db, actor: Actor, workspaceId: string, req: DropTableInput): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema, table: req.table },
    () => buildDropTableStatements(req),
    req.kind === "view" ? "drop_view" : "drop_table",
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

export function buildEditColumnStatements(req: EditColumnInput): BuiltWrite[] {
  const qualifiedTable = `${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)}`;
  const column = quoteIdentifier(req.from);
  const actions: string[] = [];

  if (req.dataType !== undefined) {
    actions.push(`ALTER COLUMN ${column} TYPE ${req.dataType} USING ${column}::${req.dataType}`);
  }
  if (req.nullable !== undefined) {
    actions.push(`ALTER COLUMN ${column} ${req.nullable ? "DROP NOT NULL" : "SET NOT NULL"}`);
  }
  if (req.defaultValue !== undefined) {
    actions.push(
      req.defaultValue === null
        ? `ALTER COLUMN ${column} DROP DEFAULT`
        : `ALTER COLUMN ${column} SET DEFAULT ${req.defaultValue}`,
    );
  }

  const statements: BuiltWrite[] = [];
  if (actions.length > 0) {
    statements.push({ sql: `ALTER TABLE ${qualifiedTable} ${actions.join(", ")}`, params: [] });
  }
  if (req.to !== undefined && req.to !== req.from) {
    statements.push({
      sql: `ALTER TABLE ${qualifiedTable} RENAME COLUMN ${column} TO ${quoteIdentifier(req.to)}`,
      params: [],
    });
  }
  if (statements.length === 0) {
    throw new QueryDeckError("At least one column change is required", "INVALID_WRITE", 400);
  }
  return statements;
}

export async function editColumn(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: EditColumnInput,
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema, table: req.table },
    () => buildEditColumnStatements(req),
    "edit_column",
  );
}
