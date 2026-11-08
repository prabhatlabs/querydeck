import type { LogRow } from "./types.js";
import type { openDb } from "./client.js";

export function logQuery(
  db: ReturnType<typeof openDb>,
  row: Omit<LogRow, "id" | "ts" | "duration_ms"> & { ts?: string; duration_ms?: number | null },
) {
  db.prepare(
    `INSERT INTO query_log
       (ts, duration_ms, actor_type, actor_id, workspace_id, operation, policy_decision, status, summary)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.ts ?? new Date().toISOString(),
    row.duration_ms ?? null,
    row.actor_type,
    row.actor_id,
    row.workspace_id ?? null,
    row.operation,
    row.policy_decision,
    row.status,
    row.summary ?? null,
  );
}
