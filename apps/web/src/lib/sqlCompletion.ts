// Schema-aware SQL completion helpers (pure, shared with tests).
// Monaco's SQL language definition ships NO completion provider, so keywords and
// functions are supplied here alongside the workspace's schemas/tables/columns.
import type { SqlCompletionResponse } from "@querydeck/types";

export type SqlCompletionKind = "schema" | "table" | "column" | "keyword" | "function";

export interface SqlCompletion {
  label: string;
  kind: SqlCompletionKind;
  detail?: string;
}

/** Common PostgreSQL keywords, roughly ordered by how often they are typed. */
const SQL_KEYWORDS = [
  "SELECT",
  "FROM",
  "WHERE",
  "AND",
  "OR",
  "NOT",
  "NULL",
  "IS NULL",
  "IS NOT NULL",
  "IN",
  "BETWEEN",
  "LIKE",
  "ILIKE",
  "ORDER BY",
  "GROUP BY",
  "HAVING",
  "LIMIT",
  "OFFSET",
  "DISTINCT",
  "AS",
  "JOIN",
  "LEFT JOIN",
  "RIGHT JOIN",
  "INNER JOIN",
  "FULL JOIN",
  "CROSS JOIN",
  "ON",
  "USING",
  "INSERT INTO",
  "VALUES",
  "UPDATE",
  "SET",
  "DELETE FROM",
  "RETURNING",
  "ON CONFLICT",
  "DO UPDATE",
  "DO NOTHING",
  "WITH",
  "UNION",
  "UNION ALL",
  "INTERSECT",
  "EXCEPT",
  "CASE",
  "WHEN",
  "THEN",
  "ELSE",
  "END",
  "CAST",
  "ASC",
  "DESC",
  "EXISTS",
  "ANY",
  "ALL",
  "TRUE",
  "FALSE",
  "CREATE TABLE",
  "CREATE INDEX",
  "CREATE VIEW",
  "ALTER TABLE",
  "DROP TABLE",
  "TRUNCATE",
  "EXPLAIN",
  "EXPLAIN ANALYZE",
];

/** Frequent PostgreSQL functions; `(` is inserted by the user. */
const SQL_FUNCTIONS = [
  "count",
  "sum",
  "avg",
  "min",
  "max",
  "coalesce",
  "nullif",
  "now",
  "current_date",
  "current_timestamp",
  "date_trunc",
  "extract",
  "age",
  "to_char",
  "to_date",
  "to_timestamp",
  "to_json",
  "to_jsonb",
  "jsonb_build_object",
  "jsonb_build_array",
  "jsonb_agg",
  "json_agg",
  "array_agg",
  "string_agg",
  "lower",
  "upper",
  "initcap",
  "length",
  "substring",
  "position",
  "trim",
  "replace",
  "split_part",
  "concat",
  "concat_ws",
  "round",
  "ceil",
  "floor",
  "abs",
  "greatest",
  "least",
  "generate_series",
  "row_number",
  "rank",
  "dense_rank",
  "lag",
  "lead",
  "exists",
];

/** Returns the identifier before a trailing dot (`users.` -> "users"), if any. */
export function trailingQualifier(textBefore: string): string | null {
  const match = /([A-Za-z_][A-Za-z0-9_]*)\.\s*$/.exec(textBefore);
  return match ? match[1]! : null;
}

export function sqlCompletions(meta: SqlCompletionResponse, qualifier: string | null): SqlCompletion[] {
  const tablesBySchema = new Map<string, Set<string>>();
  const columnsByTable = new Map<string, Map<string, string>>();
  for (const row of meta) {
    if (!tablesBySchema.has(row.schema)) tablesBySchema.set(row.schema, new Set());
    tablesBySchema.get(row.schema)!.add(row.table);
    if (!columnsByTable.has(row.table)) columnsByTable.set(row.table, new Map());
    const cols = columnsByTable.get(row.table)!;
    if (!cols.has(row.column)) cols.set(row.column, row.dataType);
  }

  if (!qualifier) {
    const schemas: SqlCompletion[] = [...tablesBySchema.keys()].map((schema) => ({ label: schema, kind: "schema" }));
    const tables: SqlCompletion[] = [...columnsByTable.keys()].map((table) => ({ label: table, kind: "table" }));
    // A schema/table that shares a keyword's name is suggested once (as the object).
    const taken = new Set([...schemas, ...tables].map((c) => c.label.toLowerCase()));
    const keywords: SqlCompletion[] = SQL_KEYWORDS.filter((k) => !taken.has(k.toLowerCase())).map((label) => ({
      label,
      kind: "keyword",
    }));
    const functions: SqlCompletion[] = SQL_FUNCTIONS.filter((f) => !taken.has(f.toLowerCase())).map((label) => ({
      label,
      kind: "function",
    }));
    return [...schemas, ...tables, ...keywords, ...functions];
  }

  const columns = columnsByTable.get(qualifier);
  if (columns) {
    return [...columns.entries()].map(([column, dataType]) => ({
      label: column,
      kind: "column" as const,
      detail: dataType,
    }));
  }
  const tables = tablesBySchema.get(qualifier);
  if (tables) return [...tables].map((table) => ({ label: table, kind: "table" as const }));
  return [];
}
