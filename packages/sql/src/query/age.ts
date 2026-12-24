// rows.maxAgeDays enforcement for SQL (audit fix): resolve a timestamp/date column
// per referenced relation from the PostgreSQL catalogue and expose a relation-bound
// predicate (applied via applySqlRowFilters / structured-write predicates). Fails
// closed when the policy requests an age window but no usable timestamp column exists.
import { QueryDeckError, type Db } from "@querydeck/core";
import type { SqlPolicy } from "@querydeck/types";
import type { PgClient } from "../connection/client.js";
import { quoteIdentifier } from "../ident.js";
import { runSql } from "./run.js";

const PREFERRED_AGE_COLUMNS = [
  "created_at",
  "updated_at",
  "timestamp",
  "ts",
  "occurred_at",
  "recorded_at",
  "event_time",
  "created",
  "updated",
];

const DATE_TYPE_NAMES = new Set([
  "timestamp",
  "timestamptz",
  "date",
  "timestamp without time zone",
  "timestamp with time zone",
]);

interface ColumnRow {
  column_name: string;
  type_name: string;
}

function chooseAgeColumn(columns: ColumnRow[]): string | null {
  const dateCols = columns.filter((c) => DATE_TYPE_NAMES.has((c.type_name ?? "").toLowerCase()));
  if (dateCols.length === 0) return null;
  for (const preferred of PREFERRED_AGE_COLUMNS) {
    const found = dateCols.find((c) => c.column_name.toLowerCase() === preferred);
    if (found) return found.column_name;
  }
  return null;
}

export function buildAgePredicate(column: string, maxAgeDays: number): string {
  const days = Math.max(1, Math.floor(Number.isFinite(maxAgeDays) ? maxAgeDays : 1));
  // Keep this parseable by pgsql-ast-parser (used for row-filter AST injection);
  // make_interval(days => N) uses `=>` which that parser rejects.
  return `${quoteIdentifier(column)} >= now() - interval '${days} days'`;
}

export interface SqlAgeFilter {
  filter: string;
  column: string;
}

/**
 * Resolve age predicates for each referenced table. Returns a map keyed by both
 * `schema.table` and `table` (lower-case) so AST relation lookups can find it.
 */
export async function resolveSqlAgeFilters(
  client: PgClient,
  scopes: Array<{ schema?: string; table: string }>,
  policy: SqlPolicy,
  timeoutMs: number,
): Promise<Map<string, SqlAgeFilter>> {
  const maxAgeDays = policy.controls.rows.maxAgeDays;
  const out = new Map<string, SqlAgeFilter>();
  if (maxAgeDays == null || scopes.length === 0) return out;
  for (const scope of scopes) {
    const key = `${scope.schema ? `${scope.schema}.` : ""}${scope.table}`.toLowerCase();
    if (out.has(key)) continue;
    const qualified = scope.schema
      ? `${quoteIdentifier(scope.schema)}.${quoteIdentifier(scope.table)}`
      : quoteIdentifier(scope.table);
    const rows = (await runSql(
      client,
      timeoutMs,
      `SELECT a.attname AS column_name, t.typname AS type_name
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         JOIN pg_attribute a ON a.attrelid = c.oid
         JOIN pg_type t ON t.oid = a.atttypid
        WHERE c.oid = to_regclass($1)
          AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY a.attnum`,
      [qualified],
    )) as unknown as ColumnRow[];
    const column = chooseAgeColumn(rows);
    if (!column) {
      throw QueryDeckError.blocked(
        `this policy enforces rows.maxAgeDays=${maxAgeDays} but no timestamp/date column could be resolved on "${key}" — elevate or adjust the policy`,
        "MAX_AGE_UNENFORCEABLE",
        403,
      );
    }
    const filter: SqlAgeFilter = { column, filter: buildAgePredicate(column, maxAgeDays) };
    out.set(key, filter);
    if (!out.has(scope.table.toLowerCase())) out.set(scope.table.toLowerCase(), filter);
  }
  return out;
}

/** Lookup helper for AST relation scopes (schema.table first, then bare table). */
export function ageFilterFor(
  filters: Map<string, SqlAgeFilter> | undefined,
  scope: { schema?: string; table: string },
): string | null {
  if (!filters || filters.size === 0) return null;
  const qualified = `${scope.schema ? `${scope.schema}.` : ""}${scope.table}`.toLowerCase();
  return filters.get(qualified)?.filter ?? filters.get(scope.table.toLowerCase())?.filter ?? null;
}

/** Resolve an age predicate for a single structured-write target table. */
export async function resolveSqlAgeFilterForTable(
  db: Db,
  client: PgClient,
  scope: { schema?: string; table: string },
  policy: SqlPolicy,
  timeoutMs: number,
): Promise<string | null> {
  void db;
  const map = await resolveSqlAgeFilters(client, [scope], policy, timeoutMs);
  return ageFilterFor(map, scope);
}
