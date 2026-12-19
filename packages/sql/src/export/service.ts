// Table export (spec §7.1) through the shared pipeline: policy-gated, capped at the
// effective row limit (explicit truncation flag), logged as ONE export operation.
// The old controller exported a silent 200-row page with no logging.
import {
  assertDangerousAllowed,
  bindingTargetFor,
  buildExportPayload,
  maskRows,
  resolveSqlGuard,
  resolveWorkspaceForEngine,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, ExportFormat, ExportPayload } from "@querydeck/types";
import { quoteIdentifier } from "../ident.js";
import { getClientForWorkspace } from "../connection/pool.js";
import { runSql, type SqlRow } from "../query/run.js";
import { sessionFromPolicy } from "../query/session.js";

export async function exportTable(
  db: Db,
  actor: Actor,
  workspaceId: string,
  opts: { schema: string; table: string; format: ExportFormat },
): Promise<ExportPayload> {
  const { schema, table, format } = opts;
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `sql:export ${schema}.${table} ${format}`, target: `${schema}.${table}` },
    async () => {
      assertDangerousAllowed(db, actor, workspaceId, "postgres", "export");
      const { limits, policy } = resolveSqlGuard(db, actor, workspaceId, [{ op: "read", schema, table }]);
      // Resolve (and decrypt) only AFTER binding+policy pass.
      const { uri, ssl, connectTimeoutMs } = resolveWorkspaceForEngine(
        db,
        workspaceId,
        "postgres",
        bindingTargetFor(db, actor, workspaceId),
      );
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs);
      const qualified = `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
      const pageSize = Math.max(1, Math.min(limits.maxPageSize, limits.maxRows));
      const session = actor.type === "agent" ? sessionFromPolicy(policy) : undefined;
      const rows: SqlRow[] = [];
      for (let offset = 0; offset < limits.maxRows; offset += pageSize) {
        const batch = await runSql(
          client,
          limits.timeoutMs,
          `SELECT * FROM ${qualified} LIMIT $1 OFFSET $2`,
          [Math.min(pageSize, limits.maxRows - offset), offset],
          session,
        );
        rows.push(...batch);
        if (batch.length < pageSize) break;
      }
      const countRows = await runSql(
        client,
        limits.timeoutMs,
        `SELECT COUNT(*) AS c FROM ${qualified}`,
        undefined,
        session,
      );
      const total = Number(countRows[0]?.c ?? rows.length);
      const pii = policy.controls.rows.piiClasses[table];
      const visible = actor.type === "agent" ? maskRows(rows, policy.controls.fields, table, "export", pii) : rows;
      const columns = visible.length > 0 ? Object.keys(visible[0]!) : [];
      return buildExportPayload({ rows: visible, columns, format, name: table, total });
    },
    (p) => `${p.truncated ? "truncated " : ""}${p.contentType}`,
  );
}
