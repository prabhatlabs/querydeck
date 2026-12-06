// Table export (spec §7.1) through the shared pipeline: policy-gated, capped at the
// effective row limit (explicit truncation flag), logged as ONE export operation.
// The old controller exported a silent 200-row page with no logging.
import {
  buildExportPayload,
  LIMITS,
  guardSql,
  resolveWorkspaceForEngine,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, ExportFormat, ExportPayload } from "@querydeck/types";
import { quoteIdentifier } from "../ident.js";
import { getClientForWorkspace } from "../connection/pool.js";
import { runSql, type SqlRow } from "../query/run.js";

export async function exportTable(
  db: Db,
  actor: Actor,
  workspaceId: string,
  opts: { schema: string; table: string; format: ExportFormat },
): Promise<ExportPayload> {
  const { schema, table, format } = opts;
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `sql:export ${schema}.${table} ${format}` },
    async () => {
      const limits = guardSql(db, actor, workspaceId, [{ op: "read", schema, table }]);
      // Resolve (and decrypt) only AFTER binding+policy pass.
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const client = getClientForWorkspace(workspaceId, uri, ssl);
      const qualified = `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
      const pageSize = Math.min(LIMITS.MAX_PAGE_SIZE, limits.maxRows);
      const rows: SqlRow[] = [];
      let total = 0;
      for (let offset = 0; offset < limits.maxRows; offset += pageSize) {
        const batch = await runSql(client, limits.timeoutMs, `SELECT * FROM ${qualified} LIMIT $1 OFFSET $2`, [
          Math.min(pageSize, limits.maxRows - offset),
          offset,
        ]);
        rows.push(...batch);
        if (batch.length < pageSize) break;
      }
      const countRows = await runSql(client, limits.timeoutMs, `SELECT COUNT(*) AS c FROM ${qualified}`);
      total = Number(countRows[0]?.c ?? rows.length);
      const columns = rows.length > 0 ? Object.keys(rows[0]!) : [];
      return buildExportPayload({ rows, columns, format, name: table, total });
    },
    (p) => `${p.truncated ? "truncated " : ""}${p.contentType}`,
  );
}
