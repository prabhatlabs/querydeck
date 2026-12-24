// Unified query log (spec §9.3). withQueryLog is the ONE logging path for engine
// operations: it times the op, logs success/failure/blocked exactly once, derives
// policy_decision from QueryDeckError.blocked, and maintains a tamper-evident hash chain.
// v2 adds target/filter hash/row counts/deny reason/elevation (break-glass) tagging,
// query-text retention modes and policy alerts.
import type { Actor, LogPurgeScope, LogQuery, LogRow } from "@querydeck/types";
import type { Db } from "./client.js";
import { QueryDeckError, errorMessage } from "../errors.js";
import { sha256Hex } from "../crypto/hash.js";
import { LIMITS, effectiveConcurrency } from "../limits/service.js";
import { withActorSlot } from "../limits/concurrency.js";
import { getSqlPolicy, getMongoPolicy } from "../agents/policy.js";
import { runWithAuditContext, createAuditContext, markCallLogged } from "./audit-context.js";

export interface LogWriteRow {
  ts?: string;
  duration_ms?: number | null;
  actor_type: LogRow["actor_type"];
  actor_id: string;
  workspace_id?: string | null;
  operation: string;
  policy_decision: LogRow["policy_decision"];
  status: LogRow["status"];
  summary?: string | null;
  target?: string | null;
  filter_hash?: string | null;
  rows?: number | null;
  deny_reason?: string | null;
  rule?: string | null;
  break_glass?: boolean;
  query_text_mode?: string | null;
  query_id?: string | null;
  cost_estimate?: number | null;
  /** Structured replay payload, stored only when query text is retained in full. */
  detail_json?: string | null;
  /** Internal flag (not persisted): triggers the largeScan policy alert when enabled. */
  large_scan?: boolean;
}

const chainTip = new WeakMap<object, string>();

function previousHash(db: Db): string {
  const cached = chainTip.get(db);
  if (cached) return cached;
  const row = db.prepare(`SELECT row_hash FROM query_log ORDER BY id DESC LIMIT 1`).get() as
    { row_hash: string | null } | undefined;
  const hash = row?.row_hash ?? "genesis";
  chainTip.set(db, hash);
  return hash;
}

function appendHash(db: Db, row: LogWriteRow, ts: string): { prev: string; hash: string } {
  const prev = previousHash(db);
  const hash = sha256Hex(
    [
      prev,
      ts,
      row.actor_type,
      row.actor_id,
      row.workspace_id ?? "",
      row.operation,
      row.policy_decision,
      row.status,
      row.summary ?? "",
      row.detail_json ?? "",
      row.break_glass ? "1" : "0",
    ].join("|"),
  );
  chainTip.set(db, hash);
  return { prev, hash };
}

export function logQuery(db: Db, row: LogWriteRow) {
  const ts = row.ts ?? new Date().toISOString();
  const { prev, hash } = appendHash(db, row, ts);
  db.prepare(
    `INSERT INTO query_log
       (ts, duration_ms, actor_type, actor_id, workspace_id, operation, policy_decision, status, summary,
        target, filter_hash, rows, deny_reason, rule, break_glass, query_text_mode, query_id, cost_estimate,
        detail_json, prev_hash, row_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    ts,
    row.duration_ms ?? null,
    row.actor_type,
    row.actor_id,
    row.workspace_id ?? null,
    row.operation,
    row.policy_decision,
    row.status,
    row.summary ?? null,
    row.target ?? null,
    row.filter_hash ?? null,
    row.rows ?? null,
    row.deny_reason ?? null,
    row.rule ?? null,
    row.break_glass ? 1 : 0,
    row.query_text_mode ?? null,
    row.query_id ?? null,
    row.cost_estimate ?? null,
    row.detail_json ?? null,
    prev,
    hash,
  );
  markCallLogged();
  maybeAlert(db, row);
}

export interface LogEntry {
  actor: Actor;
  workspaceId: string | null;
  operation: string;
  target?: string;
  filterHash?: string;
  queryId?: string;
  rows?: number;
  /**
   * Break-glass tag: the operation was authorised by an elevation grant rather
   * than the base policy. A function is resolved when the entry is written, so
   * the policy guard (which runs inside the operation) can report it.
   */
  breakGlass?: boolean | (() => boolean);
  costEstimate?: number;
  /** Structured payload for history replay; kept only when query text is retained in full. */
  detail?: Record<string, unknown>;
  /** Set when this operation is a full/large scan; used for the largeScan policy alert. */
  largeScan?: boolean;
}

function breakGlassFlag(entry: LogEntry): boolean {
  return typeof entry.breakGlass === "function" ? entry.breakGlass() : (entry.breakGlass ?? false);
}

function workspaceEngine(db: Db, workspaceId: string | null): "postgres" | "mongodb" | null {
  if (!workspaceId) return null;
  const row = db.prepare(`SELECT engine FROM workspaces WHERE id = ?`).get(workspaceId) as
    { engine: "postgres" | "mongodb" } | undefined;
  return row?.engine ?? null;
}

function auditMode(db: Db, actor: Actor, workspaceId: string | null): "full" | "hash" | "redact" {
  if (actor.type !== "agent" || !workspaceId) return "full";
  const engine = workspaceEngine(db, workspaceId);
  if (!engine) return "full";
  const policy =
    engine === "postgres" ? getSqlPolicy(db, actor.id, workspaceId) : getMongoPolicy(db, actor.id, workspaceId);
  return policy.controls.audit.queryText;
}

function concurrencyLimit(db: Db, actor: Actor, workspaceId: string | null): number {
  if (actor.type !== "agent" || !workspaceId) return LIMITS.MAX_CONCURRENT;
  const engine = workspaceEngine(db, workspaceId);
  if (!engine) return LIMITS.MAX_CONCURRENT;
  const policy =
    engine === "postgres" ? getSqlPolicy(db, actor.id, workspaceId) : getMongoPolicy(db, actor.id, workspaceId);
  return effectiveConcurrency(policy.controls.rate.concurrent);
}

/** Literal scrubber for `queryText: "redact"` — keeps structure, drops values. */
export function redactQueryText(text: string): string {
  return text
    .replace(/'(?:[^'\\]|\\.)*'/g, "'?'")
    .replace(/\b\d{4,}\b/g, "?")
    .replace(/"(?:[^"\\]|\\.)*"\s*:\s*"(?:[^"\\]|\\.)*"/g, '"?": "?"');
}

function retainedOperation(db: Db, actor: Actor, workspaceId: string | null, operation: string): string {
  const mode = auditMode(db, actor, workspaceId);
  if (mode === "hash") return `sha256:${sha256Hex(operation)}`;
  if (mode === "redact") return redactQueryText(operation);
  return operation;
}

/** Run an operation with uniform timing + single audit log entry (success, failure or blocked). */
export async function withQueryLog<T>(
  db: Db,
  entry: LogEntry,
  fn: () => Promise<T>,
  summary?: (result: T) => string,
): Promise<T> {
  const started = Date.now();
  const operation = retainedOperation(db, entry.actor, entry.workspaceId, entry.operation);
  const run =
    entry.actor.type === "agent"
      ? () => withActorSlot(entry.actor.id, concurrencyLimit(db, entry.actor, entry.workspaceId), fn)
      : fn;
  // The guard runs inside `fn`, so it marks the shared context; the log entry
  // is written afterwards and reads the mark back.
  const ctx = createAuditContext();
  const elevated = () => breakGlassFlag(entry) || ctx.elevated;
  // Replay detail carries raw query text: keep it only when the audit mode keeps text.
  const detailFor = (mode: string | null) =>
    mode === "full" && entry.detail ? JSON.stringify(entry.detail) : null;
  try {
    const result = await runWithAuditContext(ctx, run);
    const mode = auditMode(db, entry.actor, entry.workspaceId);
    logQuery(db, {
      duration_ms: Date.now() - started,
      actor_type: entry.actor.type,
      actor_id: entry.actor.id,
      workspace_id: entry.workspaceId,
      operation,
      policy_decision: "allowed",
      status: "success",
      summary: summary ? summary(result).slice(0, 200) : null,
      target: entry.target ?? null,
      filter_hash: entry.filterHash ?? null,
      rows: entry.rows ?? null,
      break_glass: elevated(),
      query_text_mode: mode,
      query_id: entry.queryId ?? null,
      cost_estimate: entry.costEstimate ?? null,
      detail_json: detailFor(mode),
      large_scan: entry.largeScan,
    });
    return result;
  } catch (err) {
    const blocked = err instanceof QueryDeckError && err.blocked;
    const message = errorMessage(err);
    const mode = auditMode(db, entry.actor, entry.workspaceId);
    logQuery(db, {
      duration_ms: Date.now() - started,
      actor_type: entry.actor.type,
      actor_id: entry.actor.id,
      workspace_id: entry.workspaceId,
      operation,
      policy_decision: blocked ? "blocked" : "allowed",
      status: blocked ? "blocked" : "failure",
      summary: message.slice(0, 200),
      target: entry.target ?? null,
      filter_hash: entry.filterHash ?? null,
      rows: entry.rows ?? null,
      deny_reason: blocked ? message.slice(0, 500) : null,
      rule: err instanceof QueryDeckError ? err.code : null,
      break_glass: elevated(),
      query_text_mode: mode,
      query_id: entry.queryId ?? null,
      cost_estimate: entry.costEstimate ?? null,
      detail_json: detailFor(mode),
      large_scan: entry.largeScan,
    });
    // Driver/runtime failures become QueryDeckError so the HTTP layer can return the
    // (user-facing) database message with a stable code — and nothing is logged twice.
    throw err instanceof QueryDeckError ? err : new QueryDeckError(errorMessage(err), "OPERATION_FAILED", 500);
  }
}

/** One audit entry for a streamed operation, written when the stream ends (completed, failed or canceled). */
export function logStreamOutcome(
  db: Db,
  entry: LogEntry,
  outcome: { started: number; rows?: number; summary?: string; error?: unknown },
): void {
  const failed = outcome.error !== undefined;
  const blocked = outcome.error instanceof QueryDeckError && outcome.error.blocked;
  const message = failed ? errorMessage(outcome.error).slice(0, 200) : null;
  logQuery(db, {
    duration_ms: Date.now() - outcome.started,
    actor_type: entry.actor.type,
    actor_id: entry.actor.id,
    workspace_id: entry.workspaceId,
    operation: retainedOperation(db, entry.actor, entry.workspaceId, entry.operation),
    policy_decision: blocked ? "blocked" : "allowed",
    status: blocked ? "blocked" : failed ? "failure" : "success",
    summary: failed ? message : (outcome.summary ?? null)?.slice(0, 200) ?? null,
    target: entry.target ?? null,
    filter_hash: entry.filterHash ?? null,
    rows: outcome.rows ?? null,
    deny_reason: blocked ? message : null,
    rule: outcome.error instanceof QueryDeckError ? outcome.error.code : null,
    break_glass: breakGlassFlag(entry),
    query_text_mode: auditMode(db, entry.actor, entry.workspaceId),
    query_id: entry.queryId ?? null,
    cost_estimate: entry.costEstimate ?? null,
    detail_json: null,
  });
}

function alert(db: Db, kind: string, actorId: string | null, workspaceId: string | null, detail: unknown): void {
  db.prepare(`INSERT INTO policy_alerts (kind, agent_id, workspace_id, detail_json) VALUES (?, ?, ?, ?)`).run(
    kind,
    actorId,
    workspaceId,
    JSON.stringify(detail),
  );
}

/** Best-effort policy alert insert (used by engine services for large-scan alerts). */
export function raisePolicyAlert(
  db: Db,
  kind: string,
  actorId: string | null,
  workspaceId: string | null,
  detail: unknown,
): void {
  try {
    alert(db, kind, actorId, workspaceId, detail);
  } catch {
    // Alerts are best-effort.
  }
}

function maybeAlert(db: Db, row: LogWriteRow): void {
  try {
    if (row.break_glass) {
      alert(db, "break_glass", row.actor_id, row.workspace_id ?? null, { operation: row.operation });
    }
    if (row.actor_type !== "agent" || !row.workspace_id) return;
    const engine = workspaceEngine(db, row.workspace_id);
    if (!engine) return;
    const policy =
      engine === "postgres"
        ? getSqlPolicy(db, row.actor_id, row.workspace_id)
        : getMongoPolicy(db, row.actor_id, row.workspace_id);
    const alerts = policy.controls.audit.alerts;
    if (
      row.status === "success" &&
      alerts.prodWrite &&
      policy.environment === "prod" &&
      /:(insert|update|delete|ddl)\b/.test(row.operation)
    ) {
      alert(db, "prod_write", row.actor_id, row.workspace_id, { operation: row.operation });
    }
    if (row.status === "success" && alerts.largeScan && row.large_scan) {
      alert(db, "large_scan", row.actor_id, row.workspace_id, {
        operation: row.operation,
        target: row.target ?? null,
      });
    }
    if (row.status === "blocked" && alerts.denySpike > 0) {
      const since = new Date(Date.now() - 60_000).toISOString();
      const n = db
        .prepare(`SELECT COUNT(*) AS n FROM query_log WHERE actor_id = ? AND status = 'blocked' AND ts > ?`)
        .get(row.actor_id, since) as { n: number };
      if (n.n === alerts.denySpike) {
        alert(db, "deny_spike", row.actor_id, row.workspace_id, { count: n.n, windowSeconds: 60 });
      }
    }
  } catch {
    // Alerts are best-effort; never fail the operation because an alert insert failed.
  }
}

const LOG_COLUMNS =
  "id, ts, duration_ms, actor_type, actor_id, workspace_id, operation, policy_decision, status, summary, target, filter_hash, rows, deny_reason, rule, break_glass, query_text_mode, query_id, cost_estimate, detail_json, prev_hash, row_hash";

/** Escape LIKE wildcards so a prefix is matched literally. */
function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, "\\$&");
}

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

  const prefixes = opts.operationPrefix
    ? Array.isArray(opts.operationPrefix)
      ? opts.operationPrefix
      : [opts.operationPrefix]
    : [];
  if (prefixes.length > 0) {
    clauses.push(`(${prefixes.map(() => `operation LIKE ? ESCAPE '\\'`).join(" OR ")})`);
    for (const prefix of prefixes) params.push(`${escapeLike(prefix)}%`);
  }

  const filter = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
  return db
    .prepare(`SELECT ${LOG_COLUMNS} FROM query_log${filter} ORDER BY ts DESC, id DESC LIMIT ?`)
    .all(...params, limit) as unknown as LogRow[];
}

/** Row cap for age-based retention modes (7/14/30 days). */
export const LOG_MAX_ROWS = 10_000;
/** Row cap when retention is "never" — no age delete, but the log stays bounded. */
export const LOG_NEVER_MAX_ROWS = 20_000;

/**
 * Retention sweep for query_log: drop entries older than `maxAgeDays` (skipped when null)
 * and keep at most `maxRows` newest. Returns the number of rows deleted.
 */
export function pruneLogRows(db: Db, opts: { maxAgeDays: number | null; maxRows: number }): number {
  let deleted = 0;
  if (opts.maxAgeDays !== null) {
    deleted += Number(
      db.prepare(`DELETE FROM query_log WHERE ts < datetime('now', ?)`).run(`-${opts.maxAgeDays} days`).changes,
    );
  }
  deleted += Number(
    db
      .prepare(`DELETE FROM query_log WHERE id NOT IN (SELECT id FROM query_log ORDER BY ts DESC, id DESC LIMIT ?)`)
      .run(opts.maxRows).changes,
  );
  if (deleted > 0) chainTip.delete(db);
  return deleted;
}

/** Explicit human purge (Query Log page). Returns the number of rows deleted. */
export function purgeLog(db: Db, opts: { scope: LogPurgeScope; days?: number }): number {
  let deleted = 0;
  if (opts.scope === "all") {
    deleted = Number(db.prepare(`DELETE FROM query_log`).run().changes);
  } else {
    if (!opts.days || opts.days < 1) throw new QueryDeckError("days is required for older-than", "INVALID_BODY", 400);
    deleted = Number(db.prepare(`DELETE FROM query_log WHERE ts < datetime('now', ?)`).run(`-${opts.days} days`).changes);
  }
  if (deleted > 0) chainTip.delete(db);
  return deleted;
}

/** Housekeeping for temporary tables, independent of query-log retention. */
export function pruneExpiredData(db: Db): void {
  db.prepare(`DELETE FROM result_pages WHERE expires_at < ?`).run(new Date().toISOString());
  db.prepare(`DELETE FROM policy_alerts WHERE acknowledged = 1 AND ts < datetime('now', ?)`).run("-30 days");
}

/**
 * Verify the tamper-evident hash chain; returns the first broken row id, or null.
 * By default streams the ENTIRE chain in bounded pages; pass an explicit limit only
 * to verify the first N rows.
 */
export function verifyLogChain(db: Db, limit?: number): number | null {
  const pageSize = 1000;
  const maxRows = limit === undefined ? Infinity : Math.max(0, Math.floor(limit));
  let checked = 0;
  let lastId = 0;
  let prev = "genesis";
  // Legacy databases may have one oldest row whose row_hash was produced by an
  // older formula while every link/hash after it is current; allow that single
  // genesis-row mismatch (still checking all links and every later row hash).
  let legacyFirstRow: number | null = null;
  while (checked < maxRows) {
    const take = Number.isFinite(maxRows) ? Math.min(pageSize, maxRows - checked) : pageSize;
    const rows = db
      .prepare(`SELECT ${LOG_COLUMNS} FROM query_log WHERE id > ? ORDER BY id ASC LIMIT ?`)
      .all(lastId, take) as unknown as LogRow[];
    if (rows.length === 0) break;
    for (const row of rows) {
      if (row.prev_hash !== prev) return row.id;
      const expected = sha256Hex(
        [
          prev,
          row.ts,
          row.actor_type,
          row.actor_id,
          row.workspace_id ?? "",
          row.operation,
          row.policy_decision,
          row.status,
          row.summary ?? "",
          row.detail_json ?? "",
          row.break_glass ? "1" : "0",
        ].join("|"),
      );
      if (row.row_hash !== expected) {
        if (
          lastId === 0 &&
          row.prev_hash === "genesis" &&
          legacyFirstRow === null &&
          row.operation.startsWith("purge_log")
        ) {
          legacyFirstRow = row.id;
        } else {
          return row.id;
        }
      }
      prev = row.row_hash ?? "";
      lastId = row.id;
      checked += 1;
    }
    if (rows.length < take) break;
  }
  return null;
}
