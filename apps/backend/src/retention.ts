// Query-log retention sweep: runs once at startup and every 30 minutes while the
// backend is up. The saved setting decides the age window; "never" disables age
// pruning but keeps the 20k row cap so the log cannot grow unbounded. Expired
// result pages and acknowledged alerts are cleaned on every sweep regardless.
import {
  getLogRetention,
  pruneExpiredData,
  pruneLogRows,
  LOG_MAX_ROWS,
  LOG_NEVER_MAX_ROWS,
  type Db,
} from "@querydeck/core";

export const RETENTION_SWEEP_INTERVAL_MS = 30 * 60 * 1000;

/** Apply the saved retention setting once. Returns the number of log rows deleted. */
export function runRetentionSweep(db: Db): number {
  const retention = getLogRetention(db);
  const deleted =
    retention === "never"
      ? pruneLogRows(db, { maxAgeDays: null, maxRows: LOG_NEVER_MAX_ROWS })
      : pruneLogRows(db, { maxAgeDays: Number(retention), maxRows: LOG_MAX_ROWS });
  pruneExpiredData(db);
  return deleted;
}

/** Run the first sweep now, then every 30 minutes. Returns a stop function. */
export function startRetentionSweep(db: Db): () => void {
  runRetentionSweep(db);
  const timer = setInterval(() => runRetentionSweep(db), RETENTION_SWEEP_INTERVAL_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
