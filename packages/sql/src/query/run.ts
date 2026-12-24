// Shared execution helper: every SQL operation runs through here so the effective
// timeout is enforced SERVER-side. The pooled connection carries the global
// statement_timeout (startup parameter); stricter per-agent policy timeouts and session
// settings use transaction-local set_config. No client-side Promise.race (it never
// canceled the statement and leaked a timer per query).
import { LIMITS, QueryDeckError } from "@querydeck/core";
import type { PgClient } from "../connection/client.js";
import { registerCancelableQuery } from "./cancel.js";
import { hasSessionSettings, type SqlSessionSettings } from "./session.js";

export type SqlRow = Record<string, unknown>;
export interface SqlStatement {
  sql: string;
  params?: unknown[];
}

async function executeStatement(
  client: Pick<PgClient, "unsafe">,
  statement: SqlStatement,
  requestId?: string,
): Promise<SqlRow[]> {
  const pending = statement.params
    ? client.unsafe(statement.sql, statement.params as never[])
    : client.unsafe(statement.sql);
  // Only the running statement is cancelable; the handle goes away in finally.
  const unregister = requestId ? registerCancelableQuery(requestId, () => pending.cancel()) : () => {};
  try {
    const rows = (await pending) as unknown;
    // postgres.js returns an array of per-statement row arrays for a simple
    // multi-statement query. Return the last statement's rows (matching runSqlBatch)
    // instead of leaking nested arrays into row masking/serialization.
    if (Array.isArray(rows) && rows.length > 0 && rows.every((r) => Array.isArray(r))) {
      return (rows[rows.length - 1] as SqlRow[]) ?? [];
    }
    return rows as SqlRow[];
  } finally {
    unregister();
  }
}

export async function runSql(
  client: PgClient,
  timeoutMs: number,
  sql: string,
  params?: unknown[],
  session?: SqlSessionSettings,
  requestId?: string,
  readOnly = false,
): Promise<SqlRow[]> {
  const ms = Math.max(1, Math.floor(timeoutMs));
  if (ms < LIMITS.QUERY_TIMEOUT_MS || hasSessionSettings(session)) {
    return runSqlBatch(client, ms, [{ sql, params }], session, requestId, readOnly);
  }
  if (readOnly) {
    return runSqlBatch(client, ms, [{ sql, params }], session, requestId, true);
  }
  return executeStatement(client, { sql, params }, requestId);
}

async function applySessionConfig(
  tx: Pick<PgClient, "unsafe">,
  ms: number,
  session?: SqlSessionSettings,
  readOnly = false,
): Promise<void> {
  if (readOnly) await tx.unsafe(`SET TRANSACTION READ ONLY`);
  await tx.unsafe(`SELECT set_config('statement_timeout', $1, true)`, [String(ms)]);
  if (session?.idleInTransactionMs !== undefined) {
    await tx.unsafe(`SELECT set_config('idle_in_transaction_session_timeout', $1, true)`, [
      String(session.idleInTransactionMs),
    ]);
  }
  if (session?.workMem) {
    await tx.unsafe(`SELECT set_config('work_mem', $1, true)`, [session.workMem]);
  }
  if (session?.parallelWorkers !== undefined) {
    await tx.unsafe(`SELECT set_config('max_parallel_workers_per_gather', $1, true)`, [
      String(session.parallelWorkers),
    ]);
  }
  if (session?.searchPath) {
    await tx.unsafe(`SELECT set_config('search_path', $1, true)`, [session.searchPath]);
  }
}

/** Execute related statements in one transaction; returns every statement's rows in order. */
export async function runSqlBatchResults(
  client: PgClient,
  timeoutMs: number,
  statements: SqlStatement[],
  session?: SqlSessionSettings,
  requestId?: string,
  readOnly = false,
): Promise<SqlRow[][]> {
  const ms = Math.max(1, Math.floor(timeoutMs));
  return client.begin(async (tx) => {
    await applySessionConfig(tx, ms, session, readOnly);
    const results: SqlRow[][] = [];
    for (const statement of statements) results.push(await executeStatement(tx, statement, requestId));
    return results;
  });
}

/**
 * Atomic guarded write: count matching rows first inside the same transaction; if
 * more than `maxAffectedRows` match, throw BEFORE mutating anything. The mutation
 * statement is then executed in the same transaction (all-or-nothing).
 */
export async function runGuardedSql(
  client: PgClient,
  timeoutMs: number,
  preflight: SqlStatement,
  maxAffectedRows: number,
  mutation: SqlStatement,
  session?: SqlSessionSettings,
  requestId?: string,
): Promise<SqlRow[]> {
  const ms = Math.max(1, Math.floor(timeoutMs));
  return client.begin(async (tx) => {
    await applySessionConfig(tx, ms, session, false);
    const countRows = await executeStatement(tx, preflight, requestId);
    const first = countRows[0] ?? {};
    const count = Number(first.c ?? first.count ?? first.n ?? 0);
    if (count > maxAffectedRows) {
      throw QueryDeckError.blocked(
        `write would affect ${count} rows; policy allows at most ${maxAffectedRows} — narrow the WHERE clause`,
        "WRITE_CAP_EXCEEDED",
        403,
      );
    }
    return executeStatement(tx, mutation, requestId);
  });
}

/** Execute related statements in one transaction with the same server-side limits and session policy. */
export async function runSqlBatch(
  client: PgClient,
  timeoutMs: number,
  statements: SqlStatement[],
  session?: SqlSessionSettings,
  requestId?: string,
  readOnly = false,
): Promise<SqlRow[]> {
  const results = await runSqlBatchResults(client, timeoutMs, statements, session, requestId, readOnly);
  return results.length > 0 ? results[results.length - 1]! : [];
}
