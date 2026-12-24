// Structured SQL writes (v2) through the shared pipeline: policy gate, mandatory/default
// row filters, capped affected rows, RETURNING policy, soft-delete rewrite, masking, ONE
// audit log entry. REST never exposes these; MCP tools call them with the agent actor —
// same code path.
import {
  QueryDeckError,
  assertResultBytes,
  canBypassAgeWindow,
  resolveSqlGuard,
  resolveWorkspaceForEngine,
  resultBytes,
  withQueryLog,
  type Db,
  type ResolvedGuard,
} from "@querydeck/core";
import type {
  Actor,
  AddConstraintInput,
  AddForeignKeyInput,
  CreateIndexInput,
  CreateSchemaInput,
  CreateTableInput,
  CreateViewInput,
  DropColumnInput,
  DropConstraintInput,
  DropIndexInput,
  DropSchemaInput,
  DropTableInput,
  EditColumnInput,
  RenameTableInput,
  SqlOperation,
  SqlPolicy,
  TruncateTableInput,
  WriteResult,
} from "@querydeck/types";
import { quoteIdentifier } from "../ident.js";
import { classifySql } from "../parser/engine.js";
import { isDdlAllowed } from "../parser/guard.js";
import { resolveSqlLineage, type SqlLineage } from "../parser/lineage.js";
import { getClientForWorkspace } from "../connection/pool.js";
import type { PgClient } from "../connection/client.js";
import { inspectSqlImportTarget } from "../import/service.js";
import { runGuardedSql, runSql, runSqlBatch } from "../query/run.js";
import { sessionFromPolicy } from "../query/session.js";
import { ageFilterFor, resolveSqlAgeFilters } from "../query/age.js";
import { assertSqlCreateViewAllowed, assertSqlViewsOnly } from "../query/access.js";
import { maskSqlRows } from "../query/mask.js";

interface WriteTarget {
  schema: string;
  table?: string;
}
interface TableTarget {
  schema: string;
  table: string;
}

interface BuiltWrite {
  sql: string;
  params: unknown[];
  /** Optional preflight count executed atomically before the mutation. */
  preflight?: { sql: string; params: unknown[] };
}

function columnsOf(record: Record<string, unknown>, what: string): string[] {
  const cols = Object.keys(record);
  if (cols.length === 0) throw new QueryDeckError(`${what} must have at least one field`, "INVALID_WRITE", 400);
  return cols;
}

function returningClause(columns: string[], mode: "none" | "filtered" | "all", alias?: string): string {
  // `RETURNING 1` yields a row per affected record without exposing any column
  // values, so the summary can report the true affected-row count.
  if (mode === "none") return " RETURNING 1";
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

function fallbackWriteLineage(target: WriteTarget): SqlLineage {
  const table = target.table ?? target.schema;
  return {
    relations: [{ schema: target.schema, table }],
    columns: new Map(),
    wildcardRelations: [{ schema: target.schema, table }],
    opaqueSources: [],
    ordered: [],
    opaque: false,
  };
}

function writeLineage(sql: string, target: WriteTarget): SqlLineage {
  try {
    return resolveSqlLineage(classifySql(sql).ast);
  } catch {
    return fallbackWriteLineage(target);
  }
}

async function runWrite(
  db: Db,
  actor: Actor,
  workspaceId: string,
  op: SqlOperation,
  target: WriteTarget,
  build: (
    guard: ResolvedGuard<SqlPolicy>,
    extraFilters: string[],
    client: PgClient,
  ) => BuiltWrite | BuiltWrite[] | Promise<BuiltWrite | BuiltWrite[]>,
  verb: string,
  precondition?: (guard: ResolvedGuard<SqlPolicy>) => void,
): Promise<WriteResult> {
  const targetName = target.table ? `${target.schema}.${target.table}` : target.schema;
  const label = `sql:${verb} ${targetName}`;
  return withQueryLog(
    db,
    { actor, workspaceId, operation: label, target: targetName },
    async () => {
      const guard = resolveSqlGuard(db, actor, workspaceId, [{ op, schema: target.schema, table: target.table }]);
      precondition?.(guard);

      // Resolve (and decrypt) only AFTER binding+policy pass.
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);

      const extraFilters: string[] = [];
      const scope = target.table ? { schema: target.schema, table: target.table } : null;
      if (actor.type === "agent" && scope && guard.policy.controls.objects.viewOnly) {
        await assertSqlViewsOnly(client, [scope], guard.policy, guard.limits.timeoutMs);
      }
      if (
        actor.type === "agent" &&
        scope &&
        (op === "update" || op === "delete") &&
        guard.policy.controls.rows.maxAgeDays != null &&
        !canBypassAgeWindow(guard, op, scope)
      ) {
        const ageMap = await resolveSqlAgeFilters(client, [scope], guard.policy, guard.limits.timeoutMs);
        const age = ageFilterFor(ageMap, scope);
        if (!age) {
          throw QueryDeckError.blocked(
            `this policy enforces rows.maxAgeDays=${guard.policy.controls.rows.maxAgeDays} but no age predicate could be resolved`,
            "MAX_AGE_UNENFORCEABLE",
            403,
          );
        }
        extraFilters.push(age);
      }

      const built = await build(guard, extraFilters, client);
      const statements = Array.isArray(built) ? built : [built];
      if (statements.length === 0) throw new QueryDeckError("No SQL statements to execute", "INVALID_WRITE", 400);
      if (actor.type === "agent" && op === "ddl") {
        for (const statement of statements) {
          if (!isDdlAllowed(guard.policy, statement.sql)) {
            throw QueryDeckError.blocked("this DDL statement is not in the policy allowlist", "DDL_DENIED", 403);
          }
        }
      }
      const started = Date.now();
      const session = actor.type === "agent" ? sessionFromPolicy(guard.policy) : undefined;
      let rows: Awaited<ReturnType<typeof runSql>>;
      if (statements.length === 1 && statements[0]!.preflight) {
        rows = await runGuardedSql(
          client,
          guard.limits.timeoutMs,
          statements[0]!.preflight,
          guard.policy.sql.writes.maxAffectedRows,
          { sql: statements[0]!.sql, params: statements[0]!.params },
          session,
        );
      } else {
        rows =
          statements.length === 1
            ? await runSql(client, guard.limits.timeoutMs, statements[0]!.sql, statements[0]!.params, session)
            : await runSqlBatch(client, guard.limits.timeoutMs, statements, session);
      }
      const duration_ms = Date.now() - started;
      const capped = rows.slice(0, guard.limits.maxRows);
      // Defense in depth: never surface the internal row-version pointer.
      for (const r of capped) delete (r as Record<string, unknown>).ctid;
      const visible =
        actor.type === "agent" && guard.policy.sql.writes.returning === "none"
          ? []
          : actor.type === "agent"
            ? maskSqlRows(
                capped,
                guard.policy.controls.fields,
                "write",
                writeLineage(statements[statements.length - 1]!.sql, target),
                guard.policy.controls.rows.piiClasses,
              )
            : capped;
      assertResultBytes(resultBytes(visible), guard.limits.maxBytes);
      const summary = `${verb} ${rows.length} row(s)`;
      return { duration_ms, summary, result: visible };
    },
    (res) => res.summary,
  );
}

export function buildInsertRecordStatement(
  req: TableTarget & { record: Record<string, unknown> },
  returningMode: "none" | "filtered" | "all",
  primaryKey?: string[],
): BuiltWrite {
  const cols = columnsOf(req.record, "record");
  const q = quoteIdentifier;
  const colList = cols.map(q).join(", ");
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
  const returning = returningClause(cols, returningMode);
  let conflictClause = "";
  if (primaryKey) {
    if (primaryKey.length === 0) {
      throw new QueryDeckError(
        `upsert requires a primary key on ${req.schema}.${req.table}`,
        "INVALID_WRITE",
        400,
      );
    }
    const nonKey = cols.filter((column) => !primaryKey.includes(column));
    const assignments =
      nonKey.length > 0
        ? nonKey.map((column) => `${q(column)} = EXCLUDED.${q(column)}`).join(", ")
        : `${q(primaryKey[0]!)} = EXCLUDED.${q(primaryKey[0]!)}`;
    conflictClause = ` ON CONFLICT (${primaryKey.map(q).join(", ")}) DO UPDATE SET ${assignments}`;
  }
  return {
    sql: `INSERT INTO ${q(req.schema)}.${q(req.table)} (${colList}) VALUES (${placeholders})${conflictClause}${returning}`,
    params: cols.map((c) => req.record[c]),
  };
}

export async function insertRecord(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: TableTarget & { record: Record<string, unknown> },
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "insert",
    req,
    async (guard, _extraFilters, client) => {
      const primaryKey = guard.policy.sql.writes.upsert
        ? (await inspectSqlImportTarget(client, req.schema, req.table)).primaryKey
        : undefined;
      return buildInsertRecordStatement(req, guard.policy.sql.writes.returning, primaryKey);
    },
    "insert",
  );
}

export function buildUpdateStatements(
  req: TableTarget & { set: Record<string, unknown>; where: Record<string, unknown> },
  policy: SqlPolicy,
  extraFilters: string[] = [],
): BuiltWrite {
  const setCols = columnsOf(req.set, "set");
  const whereCols = columnsOf(req.where, "where (refusing update without WHERE — would touch every row)");
  const q = quoteIdentifier;
  const qualified = `${q(req.schema)}.${q(req.table)}`;
  const setSql = setCols.map((c, i) => `${q(c)} = $${i + 1}`).join(", ");
  const whereSql = whereCols.map((c, i) => `${q(c)} = $${setCols.length + i + 1}`).join(" AND ");
  // The preflight has no SET clause, so its WHERE placeholders start at $1 and
  // it must receive only the WHERE values (unused SET params have no type).
  const preflightWhereSql = whereCols.map((c, i) => `${q(c)} = $${i + 1}`).join(" AND ");
  const setParams = setCols.map((c) => req.set[c]);
  const whereParams = whereCols.map((c) => req.where[c]);
  const params = [...setParams, ...whereParams];
  const filters = extraPredicates([...rowFilters(policy), ...extraFilters]);
  const returning = returningClause([...setCols, ...whereCols], policy.sql.writes.returning, "t");
  const preflight = {
    sql: `SELECT COUNT(*)::int AS c FROM ${qualified} WHERE ${preflightWhereSql}${filters}`,
    params: whereParams,
  };
  // Preflight count inside the write transaction; runGuardedSql refuses atomically
  // when more rows match than maxAffectedRows (no partial mutation).
  const sql =
    `WITH _qd_target AS (SELECT ctid FROM ${qualified} WHERE ${whereSql}${filters}) ` +
    `UPDATE ${qualified} AS t SET ${setSql} FROM _qd_target WHERE t.ctid = _qd_target.ctid${returning}`;
  return { sql, params, preflight };
}

export async function updateRecord(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: TableTarget & { set: Record<string, unknown>; where: Record<string, unknown> },
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "update",
    req,
    (guard, extraFilters) => buildUpdateStatements(req, guard.policy, extraFilters),
    "update",
  );
}

export async function deleteRecord(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: TableTarget & { where: Record<string, unknown> },
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "delete",
    req,
    (guard, extraFilters) => {
      const whereCols = columnsOf(req.where, "where (refusing delete without WHERE — would remove every row)");
      const q = quoteIdentifier;
      const qualified = `${q(req.schema)}.${q(req.table)}`;
      const whereSql = whereCols.map((c, i) => `${q(c)} = $${i + 1}`).join(" AND ");
      const params = whereCols.map((c) => req.where[c]);
      const returning = returningClause(whereCols, guard.policy.sql.writes.returning, "t");
      const soft = guard.policy.sql.writes.softDeleteField;
      const filters = extraPredicates([...rowFilters(guard.policy), ...extraFilters]);
      const preflight = {
        sql: `SELECT COUNT(*)::int AS c FROM ${qualified} WHERE ${whereSql}${filters}`,
        params,
      };
      if (soft) {
        // Soft-delete mode: never issue DELETE; mark the configured field instead.
        const sql =
          `WITH _qd_target AS (SELECT ctid FROM ${qualified} WHERE ${whereSql}${filters}) ` +
          `UPDATE ${qualified} AS t SET ${q(soft)} = TRUE FROM _qd_target WHERE t.ctid = _qd_target.ctid${returning}`;
        return { sql, params, preflight };
      }
      const sql =
        `WITH _qd_target AS (SELECT ctid FROM ${qualified} WHERE ${whereSql}${filters}) ` +
        `DELETE FROM ${qualified} AS t USING _qd_target WHERE t.ctid = _qd_target.ctid${returning}`;
      return { sql, params, preflight };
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

export function buildDropColumnStatements(req: DropColumnInput): BuiltWrite[] {
  return [
    {
      sql: `ALTER TABLE ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)} DROP COLUMN ${quoteIdentifier(req.column)}`,
      params: [],
    },
  ];
}

export async function dropColumn(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: DropColumnInput,
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema, table: req.table },
    () => buildDropColumnStatements(req),
    "drop_column",
  );
}

export function buildCreateIndexStatements(req: CreateIndexInput): BuiltWrite[] {
  if (req.columns.length === 0) throw new QueryDeckError("At least one column is required", "INVALID_WRITE", 400);
  if (new Set(req.columns).size !== req.columns.length) {
    throw new QueryDeckError("index columns must be unique", "INVALID_WRITE", 400);
  }
  const cols = req.columns.map(quoteIdentifier).join(", ");
  return [
    {
      sql: `CREATE ${req.unique ? "UNIQUE " : ""}INDEX ${quoteIdentifier(req.name)} ON ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)} (${cols})`,
      params: [],
    },
  ];
}

export async function createIndex(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: CreateIndexInput,
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema, table: req.table },
    () => buildCreateIndexStatements(req),
    "create_index",
  );
}

export function buildDropIndexStatements(req: DropIndexInput): BuiltWrite[] {
  return [
    { sql: `DROP INDEX ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.name)}`, params: [] },
  ];
}

export async function dropIndex(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: DropIndexInput,
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema, table: undefined },
    () => buildDropIndexStatements(req),
    "drop_index",
  );
}

export function buildTruncateTableStatements(req: TruncateTableInput): BuiltWrite[] {
  return [
    {
      sql: `TRUNCATE TABLE ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)}${req.restartIdentity ? " RESTART IDENTITY" : ""}`,
      params: [],
    },
  ];
}

export async function truncateTable(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: TruncateTableInput,
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema, table: req.table },
    () => buildTruncateTableStatements(req),
    "truncate_table",
    (guard) => {
      if (actor.type === "agent" && !guard.policy.sql.writes.truncate) {
        throw QueryDeckError.blocked("truncate is disabled by agent policy", "TRUNCATE_DENIED", 403);
      }
    },
  );
}

export function buildRenameTableStatements(req: RenameTableInput): BuiltWrite[] {
  if (req.table === req.newName) {
    throw new QueryDeckError("new table name must differ from the current name", "INVALID_WRITE", 400);
  }
  return [
    {
      sql: `ALTER TABLE ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)} RENAME TO ${quoteIdentifier(req.newName)}`,
      params: [],
    },
  ];
}

export async function renameTable(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: RenameTableInput,
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema, table: req.table },
    () => buildRenameTableStatements(req),
    "rename_table",
  );
}

export function buildCreateSchemaStatements(req: CreateSchemaInput): BuiltWrite[] {
  return [{ sql: `CREATE SCHEMA ${quoteIdentifier(req.schema)}`, params: [] }];
}

export async function createSchema(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: CreateSchemaInput,
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema },
    () => buildCreateSchemaStatements(req),
    "create_schema",
  );
}

export function buildDropSchemaStatements(req: DropSchemaInput): BuiltWrite[] {
  return [{ sql: `DROP SCHEMA ${quoteIdentifier(req.schema)}`, params: [] }];
}

export async function dropSchema(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: DropSchemaInput,
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema },
    () => buildDropSchemaStatements(req),
    "drop_schema",
  );
}

export function buildCreateViewStatements(req: CreateViewInput): BuiltWrite[] {
  const sql = req.sql.trim().replace(/;+\s*$/, "");
  if (!sql) throw new QueryDeckError("view definition is required", "INVALID_WRITE", 400);
  let classified: ReturnType<typeof classifySql>;
  try {
    classified = classifySql(sql);
  } catch (err) {
    throw new QueryDeckError(
      `could not parse view definition: ${err instanceof Error ? err.message : "syntax error"}`,
      "INVALID_WRITE",
      400,
    );
  }
  if (classified.writes || classified.isExplain || !classified.types.includes("select")) {
    throw new QueryDeckError("a view definition must be a single read-only SELECT", "INVALID_WRITE", 400);
  }
  if (classified.inspection.statementCount > 1) {
    throw new QueryDeckError("a view definition must be a single SELECT statement", "INVALID_WRITE", 400);
  }
  return [
    {
      sql: `CREATE VIEW ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.name)} AS ${sql}`,
      params: [],
    },
  ];
}

export async function createView(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: CreateViewInput,
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema, table: req.name },
    async (guard, _extraFilters, client) => {
      if (actor.type === "agent") {
        await assertSqlCreateViewAllowed(client, req.sql, guard.policy, guard.limits.timeoutMs);
      }
      return buildCreateViewStatements(req);
    },
    "create_view",
  );
}

export function buildAddForeignKeyStatements(req: AddForeignKeyInput): BuiltWrite[] {
  return [
    {
      sql: `ALTER TABLE ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)} ADD CONSTRAINT ${quoteIdentifier(req.name)} FOREIGN KEY (${quoteIdentifier(req.column)}) REFERENCES ${quoteIdentifier(req.refSchema)}.${quoteIdentifier(req.refTable)} (${quoteIdentifier(req.refColumn)})`,
      params: [],
    },
  ];
}

export async function addForeignKey(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: AddForeignKeyInput,
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema, table: req.table },
    () => buildAddForeignKeyStatements(req),
    "add_foreign_key",
  );
}

export function buildDropConstraintStatements(req: DropConstraintInput): BuiltWrite[] {
  return [
    {
      sql: `ALTER TABLE ${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)} DROP CONSTRAINT ${quoteIdentifier(req.name)}`,
      params: [],
    },
  ];
}

export async function dropConstraint(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: DropConstraintInput,
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema, table: req.table },
    () => buildDropConstraintStatements(req),
    "drop_constraint",
  );
}

export function buildAddConstraintStatements(req: AddConstraintInput): BuiltWrite[] {
  const qualified = `${quoteIdentifier(req.schema)}.${quoteIdentifier(req.table)}`;
  const name = quoteIdentifier(req.name);
  if (req.kind === "check") {
    const expression = req.expression?.trim();
    if (!expression) throw new QueryDeckError("check constraint expression is required", "INVALID_WRITE", 400);
    return [{ sql: `ALTER TABLE ${qualified} ADD CONSTRAINT ${name} CHECK (${expression})`, params: [] }];
  }
  const columns = req.columns ?? [];
  if (columns.length === 0) {
    throw new QueryDeckError("at least one column is required", "INVALID_WRITE", 400);
  }
  if (new Set(columns).size !== columns.length) {
    throw new QueryDeckError("constraint columns must be unique", "INVALID_WRITE", 400);
  }
  const clause = req.kind === "primary_key" ? "PRIMARY KEY" : "UNIQUE";
  return [
    {
      sql: `ALTER TABLE ${qualified} ADD CONSTRAINT ${name} ${clause} (${columns.map(quoteIdentifier).join(", ")})`,
      params: [],
    },
  ];
}

export async function addConstraint(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: AddConstraintInput,
): Promise<WriteResult> {
  return runWrite(
    db,
    actor,
    workspaceId,
    "ddl",
    { schema: req.schema, table: req.table },
    () => buildAddConstraintStatements(req),
    "add_constraint",
  );
}
