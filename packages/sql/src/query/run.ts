// Shared execution helper: every SQL operation runs through here so the effective
// timeout is enforced SERVER-side. The pooled connection carries the global
// statement_timeout (startup parameter); stricter per-agent policy timeouts and session
// settings use transaction-local set_config. No client-side Promise.race (it never
// canceled the statement and leaked a timer per query).
import { LIMITS } from "@querydeck/core";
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
    const rows = await pending;
    return rows as unknown as SqlRow[];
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
): Promise<SqlRow[]> {
  const ms = Math.max(1, Math.floor(timeoutMs));
  if (ms < LIMITS.QUERY_TIMEOUT_MS || hasSessionSettings(session)) {
    return runSqlBatch(client, ms, [{ sql, params }], session, requestId);
  }
  return executeStatement(client, { sql, params }, requestId);
}

/** Execute related statements in one transaction; returns every statement's rows in order. */
export async function runSqlBatchResults(
  client: PgClient,
  timeoutMs: number,
  statements: SqlStatement[],
  session?: SqlSessionSettings,
  requestId?: string,
): Promise<SqlRow[][]> {
  const ms = Math.max(1, Math.floor(timeoutMs));
  return client.begin(async (tx) => {
    await tx`SELECT set_config('statement_timeout', ${String(ms)}, true)`;
    if (session?.idleInTransactionMs !== undefined) {
      await tx`SELECT set_config('idle_in_transaction_session_timeout', ${String(session.idleInTransactionMs)}, true)`;
    }
    if (session?.workMem) {
      await tx`SELECT set_config('work_mem', ${session.workMem}, true)`;
    }
    if (session?.parallelWorkers !== undefined) {
      await tx`SELECT set_config('max_parallel_workers_per_gather', ${String(session.parallelWorkers)}, true)`;
    }
    if (session?.searchPath) {
      await tx`SELECT set_config('search_path', ${session.searchPath}, true)`;
    }
    const results: SqlRow[][] = [];
    for (const statement of statements) results.push(await executeStatement(tx, statement, requestId));
    return results;
  });
}

/** Execute related statements in one transaction with the same server-side limits and session policy. */
export async function runSqlBatch(
  client: PgClient,
  timeoutMs: number,
  statements: SqlStatement[],
  session?: SqlSessionSettings,
  requestId?: string,
): Promise<SqlRow[]> {
  const results = await runSqlBatchResults(client, timeoutMs, statements, session, requestId);
  return results.length > 0 ? results[results.length - 1]! : [];
}
