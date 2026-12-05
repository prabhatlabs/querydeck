// Paginated table data viewer (spec §7.1) through the shared pipeline.
// SECURITY: filter values are PARAMETERIZED — never interpolated into SQL.
// Filter columns go through the shared quoteIdentifier; LIMIT/OFFSET are parameters.
import { assertResultBytes, clampPageSize, guardSql, resolveWorkspaceForEngine, resultBytes, withQueryLog, type Db } from "@querydeck/core";
import type { Actor, PageQuery, PageResult, TableFilter } from "@querydeck/types";
import { quoteIdentifier } from "../ident.js";
import { getClientForWorkspace } from "../connection/pool.js";
import { runSql } from "../query/run.js";

function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, "\\$&");
}

/** Pure WHERE builder (unit-testable): AND-combined, parameterized filters. */
export function buildFilterClause(filters: TableFilter[] | undefined): { where: string; params: string[] } {
  const clauses: string[] = [];
  const params: string[] = [];

  for (const filter of filters ?? []) {
    const column = quoteIdentifier(filter.column);
    switch (filter.operator) {
      case "is_null":
        clauses.push(`${column} IS NULL`);
        break;
      case "is_not_null":
        clauses.push(`${column} IS NOT NULL`);
        break;
      case "equals":
        params.push(filter.value ?? "");
        clauses.push(`${column}::text = $${params.length}`);
        break;
      case "not_equals":
        params.push(filter.value ?? "");
        clauses.push(`${column}::text <> $${params.length}`);
        break;
      case "starts_with":
        params.push(`${escapeLike(filter.value ?? "")}%`);
        clauses.push(`${column}::text ILIKE $${params.length}`);
        break;
      case "ends_with":
        params.push(`%${escapeLike(filter.value ?? "")}`);
        clauses.push(`${column}::text ILIKE $${params.length}`);
        break;
      case "contains":
        params.push(`%${escapeLike(filter.value ?? "")}%`);
        clauses.push(`${column}::text ILIKE $${params.length}`);
        break;
    }
  }

  return { where: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "", params };
}

export async function readTablePage(
  db: Db,
  actor: Actor,
  workspaceId: string,
  opts: PageQuery & { schema: string; table: string },
): Promise<PageResult> {
  const { schema, table } = opts;
  return withQueryLog(db, { actor, workspaceId, operation: `sql:data ${schema}.${table}` }, async () => {
    const limits = guardSql(db, actor, workspaceId, [{ op: "read", schema, table }]);
    const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
    const pageSize = Math.min(clampPageSize(opts.pageSize ?? 100), limits.maxRows);
    const page = Number.isFinite(opts.page) ? Math.max(1, Math.floor(opts.page as number)) : 1;
    const offset = (page - 1) * pageSize;
    // `filterCol`/`filterVal` are the legacy single-filter API; keep them working.
    const filters: TableFilter[] | undefined = opts.filters?.length
      ? opts.filters
      : opts.filterCol && opts.filterVal !== undefined
        ? [{ column: opts.filterCol, operator: "contains", value: opts.filterVal }]
        : undefined;
    const { where, params } = buildFilterClause(filters);
    const order = opts.sortBy ? `ORDER BY ${quoteIdentifier(opts.sortBy)} ${opts.sortDir === "desc" ? "DESC" : "ASC"}` : "";
    const qualified = `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
    const client = getClientForWorkspace(workspaceId, uri, ssl);
    const countRows = await runSql(client, limits.timeoutMs, `SELECT COUNT(*) AS c FROM ${qualified} ${where}`, params);
    const total = Number(countRows[0]?.c ?? 0);
    const rows = await runSql(
      client, limits.timeoutMs,
      `SELECT * FROM ${qualified} ${where} ${order} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset],
    );
    assertResultBytes(resultBytes(rows), limits.maxBytes);
    const columns = rows.length > 0 ? Object.keys(rows[0]!) : [];
    return { rows, columns, total, page, pageSize, pageCount: Math.ceil(total / pageSize) || 1 };
  }, (p) => `${p.rows.length}/${p.total} rows`);
}
