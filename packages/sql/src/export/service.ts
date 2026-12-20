// Table export (spec §7.1) for the human UI. Rows are streamed page by page with no row
// cap, filters and sort match the data viewer, and one audit entry is written when the
// download ends. Agents have no export tool, so this path is human-only.
import {
  assertDangerousAllowed,
  bindingTargetFor,
  errorMessage,
  logStreamOutcome,
  QueryDeckError,
  resolveSqlGuard,
  resolveWorkspaceForEngine,
  streamExport,
  type Db,
  type ExportStream,
} from "@querydeck/core";
import type { Actor, ExportFormat, PageQuery } from "@querydeck/types";
import { quoteIdentifier } from "../ident.js";
import { tableQueryClauses } from "../data/pagination.js";
import { getClientForWorkspace } from "../connection/pool.js";
import type { PgClient } from "../connection/client.js";
import { runSql, type SqlRow } from "../query/run.js";

const EXPORT_PAGE_SIZE = 1000;

interface ExportSetup {
  client: PgClient;
  qualified: string;
  columns: string[];
  where: string;
  params: string[];
  order: string;
  timeoutMs: number;
}

async function primaryKeyOrder(client: PgClient, qualified: string): Promise<string> {
  const rows = await runSql(
    client,
    30_000,
    `SELECT a.attname AS column_name
       FROM pg_index i
       JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
      WHERE i.indrelid = $1::regclass AND i.indisprimary
      ORDER BY a.attnum`,
    [qualified],
  );
  const columns = rows.map((r) => String(r.column_name));
  return columns.length > 0 ? `ORDER BY ${columns.map(quoteIdentifier).join(", ")}` : "";
}

async function openTableExport(
  db: Db,
  actor: Actor,
  workspaceId: string,
  opts: { schema: string; table: string } & Pick<PageQuery, "filters" | "sortBy" | "sortDir">,
): Promise<ExportSetup> {
  if (actor.type !== "human") {
    throw QueryDeckError.blocked("exports are available to the human UI only", "EXPORT_HUMAN_ONLY", 403);
  }
  const { schema, table } = opts;
  assertDangerousAllowed(db, actor, workspaceId, "postgres", "export");
  const { limits } = resolveSqlGuard(db, actor, workspaceId, [{ op: "read", schema, table }]);
  const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(
    db,
    workspaceId,
    "postgres",
    bindingTargetFor(db, actor, workspaceId),
  );
  const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
  const qualified = `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
  const clauses = tableQueryClauses(opts);
  // LIMIT 0 returns the column list even for an empty table, so the CSV header is always written.
  const probe = (await client.unsafe(`SELECT * FROM ${qualified} LIMIT 0`)) as unknown as {
    columns: { name: string }[];
  };
  const order = opts.sortBy ? clauses.order : await primaryKeyOrder(client, qualified);
  return {
    client,
    qualified,
    columns: probe.columns.map((c) => c.name),
    where: clauses.where,
    params: clauses.params,
    order,
    timeoutMs: limits.timeoutMs,
  };
}

async function* tableRows(setup: ExportSetup): AsyncGenerator<SqlRow> {
  for (let offset = 0; ; offset += EXPORT_PAGE_SIZE) {
    const batch = await runSql(
      setup.client,
      setup.timeoutMs,
      `SELECT * FROM ${setup.qualified} ${setup.where} ${setup.order} LIMIT $${setup.params.length + 1} OFFSET $${setup.params.length + 2}`,
      [...setup.params, EXPORT_PAGE_SIZE, offset],
    );
    for (const row of batch) yield row;
    if (batch.length < EXPORT_PAGE_SIZE) return;
  }
}

export async function exportTable(
  db: Db,
  actor: Actor,
  workspaceId: string,
  opts: { schema: string; table: string; format: ExportFormat } & Pick<PageQuery, "filters" | "sortBy" | "sortDir">,
): Promise<ExportStream> {
  const { schema, table, format } = opts;
  const started = Date.now();
  const entry = {
    actor,
    workspaceId,
    operation: `sql:export ${schema}.${table} ${format}`,
    target: `${schema}.${table}`,
  };
  let setup: ExportSetup;
  try {
    setup = await openTableExport(db, actor, workspaceId, opts);
  } catch (err) {
    logStreamOutcome(db, entry, { started, error: err });
    throw err instanceof QueryDeckError ? err : new QueryDeckError(errorMessage(err), "OPERATION_FAILED", 500);
  }
  return streamExport({
    rows: tableRows(setup),
    columns: setup.columns,
    format,
    name: table,
    onDone: ({ rows, error }) => logStreamOutcome(db, entry, { started, rows, summary: `${rows} rows`, error }),
  });
}
