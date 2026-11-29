// Shared execution helper: every SQL operation runs through here so the effective
// timeout is enforced SERVER-side. The pooled connection carries the global
// statement_timeout (startup parameter); stricter per-agent policy timeouts use
// transaction-local set_config. No client-side Promise.race (it never canceled the
// statement and leaked a timer per query).
import { LIMITS } from "@querydeck/core";
import type { PgClient } from "../connection/client.js";

export type SqlRow = Record<string, unknown>;

export async function runSql(client: PgClient, timeoutMs: number, sql: string, params?: unknown[]): Promise<SqlRow[]> {
  const ms = Math.max(1, Math.floor(timeoutMs));
  if (ms < LIMITS.QUERY_TIMEOUT_MS) {
    const rows = await client.begin(async (tx) => {
      await tx`SELECT set_config('statement_timeout', ${String(ms)}, true)`;
      return params ? tx.unsafe(sql, params as never[]) : tx.unsafe(sql);
    });
    return rows as unknown as SqlRow[];
  }
  const rows = params ? await client.unsafe(sql, params as never[]) : await client.unsafe(sql);
  return rows as unknown as SqlRow[];
}
