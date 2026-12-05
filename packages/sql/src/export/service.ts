// Table export (spec §7.1) through the shared pipeline: policy-gated, capped at the
// effective row limit (explicit truncation flag), logged as ONE export operation.
// The old controller exported a silent 200-row page with no logging.
import { LIMITS, guardSql, resolveWorkspaceForEngine, toCsv, withQueryLog, type Db } from "@querydeck/core";
import type { Actor, ExportFormat, ExportPayload } from "@querydeck/types";
import { quoteIdentifier } from "../ident.js";
import { getClientForWorkspace } from "../connection/pool.js";
import { runSql, type SqlRow } from "../query/run.js";

function safeFilename(name: string, ext: string): string {
  return `${name.replace(/[^\w.-]/g, "_")}.${ext}`;
}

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
      const truncated = total > rows.length;
      const columns = rows.length > 0 ? Object.keys(rows[0]!) : [];
      const body = format === "json" ? JSON.stringify(rows, null, 2) : toCsv(columns, rows);
      return {
        body,
        contentType: format === "json" ? "application/json" : "text/csv",
        filename: safeFilename(table, format),
        truncated,
      };
    },
    (p) => `${p.truncated ? "truncated " : ""}${p.contentType}`,
  );
}
