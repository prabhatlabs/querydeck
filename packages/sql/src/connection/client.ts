// PostgreSQL client (spec §7). Driver: `postgres` (porsager).
// Supports local and cloud (Neon/Supabase/RDS) connections: SSL is enabled
// automatically for non-local hosts and when `sslmode=require` is in the URI.
import postgres from "postgres";
import type { SslMode } from "@dbhub/types";

export interface PgClientOptions {
  ssl?: SslMode;
}

function resolveSsl(url: string, override?: SslMode): SslMode {
  try {
    const u = new URL(url);
    const mode = u.searchParams.get("sslmode");
    if (mode === "require" || mode === "verify-ca" || mode === "verify-full") return "require";
    if (mode === "disable") return "disable";
    if (mode === "prefer" || mode === "allow") return "prefer";
  } catch { /* fall through */ }
  // Cloud hosts (anything not localhost/127.0.0.1) default to prefer.
  const host = (() => { try { return new URL(url).hostname; } catch { return ""; } })();
  if (host && host !== "127.0.0.1" && host !== "localhost" && host !== "::1") return "prefer";
  return "disable";
}

export function createPgClient(url: string, opts: PgClientOptions = {}) {
  const ssl = resolveSsl(url, opts.ssl);
  const sslOpt = ssl === "disable" ? false : ssl === "require" ? "require" : "prefer";
  return postgres(url, { connect_timeout: 10, max: 5, idle_timeout: 20, ssl: sslOpt as any });
}
export type PgClient = ReturnType<typeof createPgClient>;

const PG_ERROR_MAP: Record<string, string> = {
  "3D000": "database does not exist (check the database name in the URI)",
  "28P01": "password authentication failed (check user/password)",
  "28000": "invalid authorization (role may not exist)",
  "42501": "permission denied (role lacks the required privilege)",
  ECONNREFUSED: "connection refused — is the host/port reachable?",
  ENOTFOUND: "host not found — check the hostname in the URI",
  ETIMEDOUT: "connection timed out — host may be unreachable or firewalled",
  ECONNRESET: "connection reset by peer — often a TLS/SSL mismatch",
  SSL_NOT_SUPPORTED: "server does not support SSL — try sslmode=disable",
};

export async function testPgConnection(url: string, opts: PgClientOptions = {}): Promise<{ ok: boolean; user?: string; version?: string; error?: string }> {
  const sql = createPgClient(url, opts);
  try {
    const rows: any = await sql`SELECT 1 AS ok, current_user AS user, version() AS version`;
    await sql.end();
    return { ok: true, user: rows[0].user, version: String(rows[0].version).slice(0, 80) };
  } catch (e: any) {
    await sql.end().catch(() => {});
    const code = e?.code ?? e?.errno ?? e?.message;
    const friendly = PG_ERROR_MAP[code] ?? PG_ERROR_MAP[e?.code] ?? null;
    const detail = e?.message ?? String(e);
    return { ok: false, error: friendly ? `${friendly} (${detail})` : detail };
  }
}
