// Shared execution helper: every SQL operation runs through here so the effective
// timeout is enforced SERVER-side. The pooled connection carries the global
// statement_timeout (startup parameter); stricter per-agent policy timeouts and session
// settings use transaction-local set_config. No client-side Promise.race (it never
// canceled the statement and leaked a timer per query).
import { LIMITS } from "@querydeck/core";
import type { PgClient } from "../connection/client.js";
import { hasSessionSettings, type SqlSessionSettings } from "./session.js";

export type SqlRow = Record<string, unknown>;

export async function runSql(
  client: PgClient,
  timeoutMs: number,
  sql: string,
  params?: unknown[],
  session?: SqlSessionSettings,
): Promise<SqlRow[]> {
  const ms = Math.max(1, Math.floor(timeoutMs));
  if (ms < LIMITS.QUERY_TIMEOUT_MS || hasSessionSettings(session)) {
    const rows = await client.begin(async (tx) => {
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
      return params ? tx.unsafe(sql, params as never[]) : tx.unsafe(sql);
    });
    return rows as unknown as SqlRow[];
  }
  const rows = params ? await client.unsafe(sql, params as never[]) : await client.unsafe(sql);
  return rows as unknown as SqlRow[];
}
