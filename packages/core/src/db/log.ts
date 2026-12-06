// Unified query log (spec §9.3). withQueryLog is the ONE logging path for engine
// operations: it times the op, logs success/failure/blocked exactly once, and derives
// policy_decision from QueryDeckError.blocked — fixing double-logs, skipped failure logs,
// and blocks mislabeled "allowed".
import type { Actor, LogQuery, LogRow } from "@querydeck/types";
import type { Db } from "./client.js";
import { QueryDeckError, errorMessage } from "../errors.js";

export function logQuery(
  db: Db,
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

export interface LogEntry {
  actor: Actor;
  workspaceId: string | null;
  operation: string;
}

/** Run an operation with uniform timing + single audit log entry (success, failure or blocked). */
export async function withQueryLog<T>(
  db: Db,
  entry: LogEntry,
  fn: () => Promise<T>,
  summary?: (result: T) => string,
): Promise<T> {
  const started = Date.now();
  try {
    const result = await fn();
    logQuery(db, {
      duration_ms: Date.now() - started,
      actor_type: entry.actor.type,
      actor_id: entry.actor.id,
      workspace_id: entry.workspaceId,
      operation: entry.operation,
      policy_decision: "allowed",
      status: "success",
      summary: summary ? summary(result).slice(0, 200) : null,
    });
    return result;
  } catch (err) {
    const blocked = err instanceof QueryDeckError && err.blocked;
    logQuery(db, {
      duration_ms: Date.now() - started,
      actor_type: entry.actor.type,
      actor_id: entry.actor.id,
      workspace_id: entry.workspaceId,
      operation: entry.operation,
      policy_decision: blocked ? "blocked" : "allowed",
      status: blocked ? "blocked" : "failure",
      summary: errorMessage(err).slice(0, 200),
    });
    // Driver/runtime failures become QueryDeckError so the HTTP layer can return the
    // (user-facing) database message with a stable code — and nothing is logged twice.
    throw err instanceof QueryDeckError ? err : new QueryDeckError(errorMessage(err), "OPERATION_FAILED", 500);
  }
}

const LOG_COLUMNS =
  "id, ts, duration_ms, actor_type, actor_id, workspace_id, operation, policy_decision, status, summary";

/** Read the unified log (newest first). Validation/clamping lives here, not in controllers. */
export function listLog(db: Db, opts: LogQuery = {}): LogRow[] {
  const limit = Math.min(Math.max(1, Math.floor(opts.limit ?? 50)), 500);
  const clauses: string[] = [];
  const params: (string | number)[] = [];

  function where(column: string, value: string | undefined) {
    if (value) {
      clauses.push(`${column} = ?`);
      params.push(value);
    }
  }
  where("actor_id", opts.actor);
  where("status", opts.status);
  where("policy_decision", opts.policy);
  where("workspace_id", opts.workspace);

  const filter = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
  return db
    .prepare(`SELECT ${LOG_COLUMNS} FROM query_log${filter} ORDER BY ts DESC, id DESC LIMIT ?`)
    .all(...params, limit) as unknown as LogRow[];
}

/** Retention: drop entries older than maxAgeDays and keep at most maxRows newest. */
export function pruneLog(db: Db, opts: { maxAgeDays?: number; maxRows?: number } = {}): void {
  const maxAgeDays = opts.maxAgeDays ?? 30;
  const maxRows = opts.maxRows ?? 10_000;
  db.prepare(`DELETE FROM query_log WHERE ts < datetime('now', ?)`).run(`-${maxAgeDays} days`);
  db.prepare(`DELETE FROM query_log WHERE id NOT IN (SELECT id FROM query_log ORDER BY ts DESC, id DESC LIMIT ?)`).run(
    maxRows,
  );
}
