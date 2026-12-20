// SQL bulk import through the shared pipeline. Human-only (web app): the route passes
// HUMAN_ACTOR, there is no MCP tool, and the service rejects agents defensively.
// Rows are parsed server-side (CSV or JSON array), validated against the table's real
// columns, then written as batched, parameterized multi-row INSERTs inside ONE
// transaction with conflict handling (error / skip / upsert) and ONE audit log entry.
import {
  CsvParseError,
  QueryDeckError,
  assertHumanImport,
  importSummary,
  invalidImport,
  parseCsv,
  resolveSqlGuard,
  resolveWorkspaceForEngine,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type {
  Actor,
  ConflictMode,
  ImportResult,
  SqlImportInput,
} from "@querydeck/types";
import { quoteIdentifier } from "../ident.js";
import { getClientForWorkspace } from "../connection/pool.js";
import { runSqlBatchResults, type SqlStatement } from "../query/run.js";
import type { PgClient } from "../connection/client.js";

export interface SqlImportTargetMeta {
  /** Table columns in ordinal order. */
  columns: string[];
  primaryKey: string[];
  /** Every unique/PK index column set (order-insensitive matching). */
  uniqueSets: string[][];
}

export interface ParsedSqlImport {
  columns: string[];
  rows: unknown[][];
}

const MAX_ROWS_PER_STATEMENT = 500;
// PostgreSQL's wire protocol allows at most 65535 parameters; leave headroom.
const MAX_PARAMS_PER_STATEMENT = 60_000;

function validateColumnList(columns: string[], meta: SqlImportTargetMeta, what: string): void {
  const known = new Set(meta.columns);
  const seen = new Set<string>();
  for (const column of columns) {
    if (!known.has(column)) throw invalidImport(`${what}: unknown column "${column}"`);
    if (seen.has(column)) throw invalidImport(`${what}: duplicate column "${column}"`);
    seen.add(column);
  }
}

function validateCellCount(row: string[], expected: number, rowNumber: number): void {
  if (row.length !== expected) {
    throw invalidImport(
      `row ${rowNumber} has ${row.length} column${row.length === 1 ? "" : "s"}; expected ${expected}`,
    );
  }
}

/** Parse the raw request payload into a column list and row values (pure). */
export function parseSqlImportRows(
  req: Pick<SqlImportInput, "format" | "data" | "columns" | "header" | "emptyAsNull">,
  meta: SqlImportTargetMeta,
): ParsedSqlImport {
  if (req.format === "json") return parseJsonRows(req.data, req.columns, meta);
  return parseCsvRows(req.data, req.columns, req.header !== false, req.emptyAsNull !== false, meta);
}

function parseJsonRows(
  data: string,
  requestedColumns: string[] | undefined,
  meta: SqlImportTargetMeta,
): ParsedSqlImport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch (err) {
    throw invalidImport(`invalid JSON: ${err instanceof Error ? err.message : "parse failed"}`);
  }
  if (!Array.isArray(parsed)) throw invalidImport("JSON import must be an array of objects");
  if (parsed.length === 0) throw invalidImport("no rows to import");

  const objects = parsed.map((value, index) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw invalidImport(`row ${index + 1} must be a JSON object`);
    }
    const record = value as Record<string, unknown>;
    if (Object.keys(record).length === 0) throw invalidImport(`row ${index + 1} is empty`);
    return record;
  });

  let columns: string[];
  if (requestedColumns && requestedColumns.length > 0) {
    validateColumnList(requestedColumns, meta, "columns");
    columns = requestedColumns;
    const allowed = new Set(columns);
    for (let i = 0; i < objects.length; i++) {
      for (const key of Object.keys(objects[i]!)) {
        if (!allowed.has(key)) throw invalidImport(`row ${i + 1}: column "${key}" is not in the column list`);
      }
    }
  } else {
    const seen = new Set<string>();
    columns = [];
    for (let i = 0; i < objects.length; i++) {
      for (const key of Object.keys(objects[i]!)) {
        if (!meta.columns.includes(key)) throw invalidImport(`row ${i + 1}: unknown column "${key}"`);
        if (!seen.has(key)) {
          seen.add(key);
          columns.push(key);
        }
      }
    }
    if (columns.length === 0) throw invalidImport("no columns found in JSON rows");
  }

  const rows = objects.map((record) =>
    columns.map((column) => (Object.prototype.hasOwnProperty.call(record, column) ? record[column] : null)),
  );
  return { columns, rows };
}

function parseCsvRows(
  data: string,
  requestedColumns: string[] | undefined,
  hasHeader: boolean,
  emptyAsNull: boolean,
  meta: SqlImportTargetMeta,
): ParsedSqlImport {
  let rawRows: string[][];
  try {
    rawRows = parseCsv(data);
  } catch (err) {
    if (err instanceof CsvParseError) throw invalidImport(`CSV parse error: ${err.message}`);
    throw invalidImport(`CSV parse error: ${err instanceof Error ? err.message : "parse failed"}`);
  }
  if (rawRows.length === 0) throw invalidImport("no rows to import");

  let columns: string[];
  let dataRows: string[][];
  let rowOffset: number;
  if (hasHeader) {
    columns = rawRows[0]!.map((header) => header.trim());
    if (columns.some((column) => column === "")) throw invalidImport("header row contains an empty column name");
    validateColumnList(columns, meta, "header");
    dataRows = rawRows.slice(1);
    rowOffset = 1; // row number offset: rawRows[0] is line/record 1
  } else if (requestedColumns && requestedColumns.length > 0) {
    validateColumnList(requestedColumns, meta, "columns");
    columns = requestedColumns;
    dataRows = rawRows;
    rowOffset = 0;
  } else {
    // Headerless without an explicit mapping: positional match to the table's columns.
    const width = rawRows[0]!.length;
    if (width > meta.columns.length) {
      throw invalidImport(`row 1 has ${width} columns; table only has ${meta.columns.length}`);
    }
    columns = meta.columns.slice(0, width);
    dataRows = rawRows;
    rowOffset = 0;
  }

  if (dataRows.length === 0) throw invalidImport("no data rows to import");
  const rows = dataRows.map((row, index) => {
    const rowNumber = index + rowOffset + 1;
    validateCellCount(row, columns.length, rowNumber);
    return row.map((cell) => (emptyAsNull && cell === "" ? null : cell));
  });
  return { columns, rows };
}

/** Resolve and validate the ON CONFLICT target for upsert (pure). */
export function resolveSqlConflictColumns(
  req: Pick<SqlImportInput, "conflict" | "conflictColumns">,
  meta: SqlImportTargetMeta,
  schema: string,
  table: string,
): string[] {
  if (req.conflict !== "upsert") return [];
  const requested =
    req.conflictColumns && req.conflictColumns.length > 0 ? req.conflictColumns : meta.primaryKey;
  if (requested.length === 0) {
    throw invalidImport(
      `conflictColumns is required for upsert: ${schema}.${table} has no primary key`,
    );
  }
  validateColumnList(requested, meta, "conflictColumns");
  const sorted = [...requested].sort();
  const matchesUnique = meta.uniqueSets.some((set) => {
    if (set.length !== sorted.length) return false;
    const candidate = [...set].sort();
    return candidate.every((column, index) => column === sorted[index]);
  });
  if (!matchesUnique) {
    throw invalidImport(
      `conflictColumns (${requested.join(", ")}) do not match a primary key or unique constraint on ${schema}.${table}`,
    );
  }
  return requested;
}

export interface BuildSqlImportOptions {
  schema: string;
  table: string;
  columns: string[];
  rows: unknown[][];
  conflict: ConflictMode;
  conflictColumns?: string[];
  maxRowsPerBatch?: number;
  maxParams?: number;
}

/** Build batched multi-row INSERT statements (one transaction executes them). Pure. */
export function buildSqlImportStatements(opts: BuildSqlImportOptions): SqlStatement[] {
  const { schema, table, columns, rows, conflict } = opts;
  if (columns.length === 0) throw invalidImport("no columns to import");
  if (rows.length === 0) throw invalidImport("no rows to import");
  for (let i = 0; i < rows.length; i++) {
    if (rows[i]!.length !== columns.length) {
      throw new QueryDeckError("import row column count mismatch", "INVALID_IMPORT", 400);
    }
  }
  const conflictColumns = opts.conflictColumns ?? [];
  if (conflict === "upsert" && conflictColumns.length === 0) {
    throw invalidImport("conflictColumns is required for upsert");
  }
  const q = quoteIdentifier;
  const colList = columns.map(q).join(", ");
  const tableRef = `${q(schema)}.${q(table)}`;

  let conflictClause = "";
  if (conflict === "skip") {
    conflictClause = " ON CONFLICT DO NOTHING RETURNING 1";
  } else if (conflict === "upsert") {
    const conflictList = conflictColumns.map(q).join(", ");
    const nonKey = columns.filter((column) => !conflictColumns.includes(column));
    const assignments =
      nonKey.length > 0
        ? nonKey.map((column) => `${q(column)} = EXCLUDED.${q(column)}`).join(", ")
        : `${q(conflictColumns[0]!)} = EXCLUDED.${q(conflictColumns[0]!)}`;
    conflictClause = ` ON CONFLICT (${conflictList}) DO UPDATE SET ${assignments} RETURNING (xmax = 0) AS _qd_inserted`;
  }

  const maxParams = Math.max(columns.length, opts.maxParams ?? MAX_PARAMS_PER_STATEMENT);
  const maxRows = Math.max(
    1,
    Math.min(opts.maxRowsPerBatch ?? MAX_ROWS_PER_STATEMENT, Math.floor(maxParams / columns.length)),
  );
  const statements: SqlStatement[] = [];
  for (let start = 0; start < rows.length; start += maxRows) {
    const chunk = rows.slice(start, start + maxRows);
    const params: unknown[] = [];
    const tuples: string[] = [];
    for (const row of chunk) {
      const placeholders: string[] = [];
      for (const value of row) {
        params.push(value);
        placeholders.push(`$${params.length}`);
      }
      tuples.push(`(${placeholders.join(", ")})`);
    }
    statements.push({
      sql: `INSERT INTO ${tableRef} (${colList}) VALUES ${tuples.join(", ")}${conflictClause}`,
      params,
    });
  }
  return statements;
}

/** Derive inserted/updated/skipped counts from the per-statement row results. Pure. */
export function summarizeSqlImportResults(
  conflict: ConflictMode,
  total: number,
  results: Record<string, unknown>[][],
): { inserted: number; updated: number; skipped: number } {
  if (conflict === "error") return { inserted: total, updated: 0, skipped: 0 };
  if (conflict === "skip") {
    const inserted = results.reduce((count, rows) => count + rows.length, 0);
    return { inserted, updated: 0, skipped: Math.max(0, total - inserted) };
  }
  let inserted = 0;
  let updated = 0;
  for (const rows of results) {
    for (const row of rows) {
      const flag = row._qd_inserted;
      if (flag === true || flag === "t" || flag === "true") inserted += 1;
      else updated += 1;
    }
  }
  return { inserted, updated, skipped: 0 };
}

interface ColumnInfoRow {
  column_name: string;
}

interface UniqueIndexRow {
  index_name: string;
  is_primary: boolean;
  columns: unknown;
}

function parseArrayColumn(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      // fall through to empty list
    }
  }
  return [];
}

/** Read table columns and unique/PK column sets (without an extra audit log entry). */
export async function inspectSqlImportTarget(
  client: PgClient,
  schema: string,
  table: string,
): Promise<SqlImportTargetMeta> {
  const columnRows = (await client`
    SELECT a.attname AS column_name
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ${schema} AND c.relname = ${table}
      AND c.relkind IN ('r', 'p', 'f')
      AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY a.attnum`) as unknown as ColumnInfoRow[];
  if (columnRows.length === 0) {
    throw new QueryDeckError(
      `table "${schema}"."${table}" was not found or cannot be imported into`,
      "NOT_FOUND",
      404,
    );
  }
  const indexRows = (await client`
    SELECT i.relname AS index_name,
           ix.indisprimary AS is_primary,
           array_to_json(array_agg(a.attname ORDER BY k.ord)) AS columns
    FROM pg_index ix
    JOIN pg_class i ON i.oid = ix.indexrelid
    JOIN pg_class t ON t.oid = ix.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN LATERAL unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord) ON true
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
    WHERE n.nspname = ${schema} AND t.relname = ${table}
      AND ix.indisunique AND ix.indpred IS NULL AND ix.indexprs IS NULL
      AND k.ord <= ix.indnkeyatts
    GROUP BY i.relname, ix.indisprimary
    ORDER BY ix.indisprimary DESC, i.relname`) as unknown as UniqueIndexRow[];
  const uniqueSets: string[][] = [];
  let primaryKey: string[] = [];
  for (const row of indexRows) {
    const columns = parseArrayColumn(row.columns);
    if (columns.length === 0) continue;
    uniqueSets.push(columns);
    if (row.is_primary) primaryKey = columns;
  }
  return {
    columns: columnRows.map((row) => row.column_name),
    primaryKey,
    uniqueSets,
  };
}

function mapImportError(err: unknown): QueryDeckError | null {
  if (!err || typeof err !== "object") return null;
  const pg = err as { code?: unknown; message?: unknown; detail?: unknown };
  if (typeof pg.code !== "string") return null;
  if (pg.code === "23505") {
    const detail = typeof pg.detail === "string" ? pg.detail : typeof pg.message === "string" ? pg.message : "duplicate key";
    return new QueryDeckError(`import conflict: ${detail}`, "IMPORT_CONFLICT", 409);
  }
  if (typeof pg.message === "string") {
    return new QueryDeckError(`import failed: ${pg.message}`, "IMPORT_FAILED", 400);
  }
  return null;
}

export async function importTableData(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: Omit<SqlImportInput, "workspace">,
): Promise<ImportResult> {
  assertHumanImport(actor);
  const target = `${req.schema}.${req.table}`;
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `sql:import ${target}`, target },
    async () => {
      const guard = resolveSqlGuard(db, actor, workspaceId, [
        { op: "insert", schema: req.schema, table: req.table },
      ]);
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const meta = await inspectSqlImportTarget(client, req.schema, req.table);
      const parsed = parseSqlImportRows(req, meta);
      const conflictColumns = resolveSqlConflictColumns(req, meta, req.schema, req.table);
      const statements = buildSqlImportStatements({
        schema: req.schema,
        table: req.table,
        columns: parsed.columns,
        rows: parsed.rows,
        conflict: req.conflict,
        conflictColumns,
      });
      const started = Date.now();
      let results: Record<string, unknown>[][];
      try {
        results = (await runSqlBatchResults(client, guard.limits.timeoutMs, statements)) as Record<
          string,
          unknown
        >[][];
      } catch (err) {
        throw mapImportError(err) ?? err;
      }
      const total = parsed.rows.length;
      const counts = summarizeSqlImportResults(req.conflict, total, results);
      return {
        duration_ms: Date.now() - started,
        total,
        inserted: counts.inserted,
        updated: counts.updated,
        skipped: counts.skipped,
        summary: importSummary(counts),
      } satisfies ImportResult;
    },
    (result) => result.summary,
  );
}
