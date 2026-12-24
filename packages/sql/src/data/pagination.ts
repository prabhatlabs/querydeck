// Paginated table data viewer (spec §7.1) through the shared pipeline.
// SECURITY: filter values are PARAMETERIZED — never interpolated into SQL.
// Filter columns go through the shared quoteIdentifier; LIMIT/OFFSET are parameters.
import {
  assertResultBytes,
  bindingTargetFor,
  canBypassAgeWindow,
  clampPageSize,
  maskRows,
  resolveSqlGuard,
  resolveWorkspaceForEngine,
  resultBytes,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, PageQuery, PageResult, TableFilter } from "@querydeck/types";
import { quoteIdentifier } from "../ident.js";
import { getClientForWorkspace } from "../connection/pool.js";
import { runSql } from "../query/run.js";
import { sessionFromPolicy } from "../query/session.js";
import { ageFilterFor, resolveSqlAgeFilters } from "../query/age.js";
import { assertSqlViewsOnly } from "../query/access.js";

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

/**
 * WHERE + ORDER BY + params for one table read, shared by the data viewer and the
 * export so both apply the same filters, sort and agent row filters.
 */
export function tableQueryClauses(opts: {
  filters?: TableFilter[];
  filterCol?: string;
  filterVal?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  /** Agent mandatory/default row filters, already expressed as SQL fragments. */
  extraFilters?: string[];
}): { where: string; order: string; params: string[] } {
  // `filterCol`/`filterVal` are the legacy single-filter API; keep them working.
  const filters: TableFilter[] | undefined = opts.filters?.length
    ? opts.filters
    : opts.filterCol && opts.filterVal !== undefined
      ? [{ column: opts.filterCol, operator: "contains", value: opts.filterVal }]
      : undefined;
  const built = buildFilterClause(filters);
  const clauses = [built.where.replace(/^WHERE /, ""), ...(opts.extraFilters ?? [])].filter(Boolean);
  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const order = opts.sortBy
    ? `ORDER BY ${quoteIdentifier(opts.sortBy)} ${opts.sortDir === "desc" ? "DESC" : "ASC"}`
    : "";
  return { where, order, params: built.params };
}

export async function readTablePage(
  db: Db,
  actor: Actor,
  workspaceId: string,
  opts: PageQuery & { schema: string; table: string },
): Promise<PageResult> {
  const { schema, table } = opts;
  return withQueryLog(db, { actor, workspaceId, operation: `sql:data ${schema}.${table}` }, async () => {
    const guard = resolveSqlGuard(db, actor, workspaceId, [{ op: "read", schema, table }]);
    const { limits, policy } = guard;
    const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(
      db,
      workspaceId,
      "postgres",
      bindingTargetFor(db, actor, workspaceId),
    );
    const pageSize = Math.min(clampPageSize(opts.pageSize ?? 100), limits.maxPageSize, limits.maxRows);
    const page = Number.isFinite(opts.page) ? Math.max(1, Math.floor(opts.page as number)) : 1;
    const offset = (page - 1) * pageSize;
    const extra =
      actor.type === "agent"
        ? [...policy.controls.rows.mandatoryFilters, ...policy.controls.rows.defaultFilters]
        : [];
    const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
    if (actor.type === "agent" && policy.controls.objects.viewOnly) {
      await assertSqlViewsOnly(client, [{ schema, table }], policy, limits.timeoutMs);
    }
    if (
      actor.type === "agent" &&
      policy.controls.rows.maxAgeDays != null &&
      !canBypassAgeWindow(guard, "read", { schema, table })
    ) {
      const ageMap = await resolveSqlAgeFilters(client, [{ schema, table }], policy, limits.timeoutMs);
      const age = ageFilterFor(ageMap, { schema, table });
      if (age) extra.push(age);
    }
    const { where, order, params } = tableQueryClauses({ ...opts, extraFilters: extra });
    const qualified = `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
    const session = actor.type === "agent" ? sessionFromPolicy(policy) : undefined;
    const countRows = await runSql(client, limits.timeoutMs, `SELECT COUNT(*) AS c FROM ${qualified} ${where}`, params, session);
    const total = Number(countRows[0]?.c ?? 0);
    const rows = await runSql(
      client, limits.timeoutMs,
      `SELECT * FROM ${qualified} ${where} ${order} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset],
      session,
    );
    const pii = policy.controls.rows.piiClasses[table];
    const visible = actor.type === "agent" ? maskRows(rows, policy.controls.fields, table, "query", pii) : rows;
    assertResultBytes(resultBytes(visible), limits.maxBytes);
    const columns = visible.length > 0 ? Object.keys(visible[0]!) : [];
    return { rows: visible, columns, total, page, pageSize, pageCount: Math.ceil(total / pageSize) || 1 };
  }, (p) => `${p.rows.length}/${p.total} rows`);
}
