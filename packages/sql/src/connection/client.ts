// PostgreSQL client (spec §7). Driver: `postgres` (porsager).
// Supports local and cloud (Neon/Supabase/RDS) connections: SSL is enabled
// automatically for non-local hosts and when `sslmode=require` is in the URI.
// statement_timeout is set as a startup parameter so the SERVER cancels runaway
// queries (the old client-side Promise.race abandoned the promise but left the
// statement running, exhausting the 5-connection pool, and leaked its timer).
import postgres from "postgres";
import { LIMITS, mapConnectionError, parseConnectionUri, probeConnection, tlsMaterial, type ProbeResult } from "@querydeck/core";
import type { ParsedConnectionUri, SslMode, TlsConfig } from "@querydeck/types";

export interface PgClientOptions {
  ssl?: SslMode;
  /** Per-workspace connection timeout in ms; null/undefined uses the 10s default. */
  connectTimeoutMs?: number | null;
  /** CA certificate and optional client certificate/key (PEM). */
  tls?: TlsConfig | null;
}

function resolveSsl(parsed: ParsedConnectionUri, override?: SslMode): SslMode {
  if (override) return override;
  const mode = parsed.searchParams.sslmode;
  if (mode === "require") return "require";
  if (mode === "verify-ca" || mode === "verify-full") return mode;
  if (mode === "disable") return "disable";
  if (mode === "prefer" || mode === "allow") return "prefer";
  // Cloud hosts (anything not localhost/127.0.0.1/::1) default to prefer.
  const host = parsed.hostname;
  if (host && host !== "127.0.0.1" && host !== "localhost" && host !== "::1") return "prefer";
  return "disable";
}

/**
 * postgres.js ssl option. `require` encrypts without certificate checks; `verify-ca` checks
 * the chain only; `verify-full` checks the chain and hostname. Client material is attached
 * as tls options whenever it is configured.
 */
function pgSslOption(ssl: SslMode, tls?: TlsConfig | null) {
  if (ssl === "disable") return false;
  const material = tlsMaterial(tls);
  if (ssl === "prefer") return material ? { ...material, rejectUnauthorized: false } : "prefer";
  if (ssl === "require") return material ? { ...material, rejectUnauthorized: false } : "require";
  if (ssl === "verify-ca") return { ...material, rejectUnauthorized: true, checkServerIdentity: () => undefined };
  return { ...material, rejectUnauthorized: true };
}

export function createPgClient(url: string, opts: PgClientOptions = {}) {
  const parsed = parseConnectionUri(url);
  const ssl = resolveSsl(parsed, opts.ssl);
  const sslOpt = pgSslOption(ssl, opts.tls);
  // Explicit decoded overrides: the `postgres` driver decodes username/password
  // itself but sends `pathname` verbatim, so `my%20db` would be queried literally.
  // Passing `database` (decoded) — plus user/pass/host/port for single-host URIs —
  // makes the connection use the real names. Multi-host URIs keep the driver's
  // host handling, so only database/user/password are overridden there.
  const overrides: Record<string, unknown> = {};
  if (parsed.database) overrides.database = parsed.database;
  if (parsed.username) overrides.user = parsed.username;
  if (parsed.password) overrides.password = parsed.password;
  if (parsed.hosts.length <= 1) {
    if (parsed.hostname) overrides.host = parsed.hostname;
    if (parsed.port) {
      const p = Number.parseInt(parsed.port, 10);
      if (!Number.isNaN(p)) overrides.port = p;
    }
  }
  const connectTimeoutSeconds = opts.connectTimeoutMs
    ? Math.max(1, Math.ceil(opts.connectTimeoutMs / 1000))
    : 10;
  return postgres(parsed.raw, {
    connect_timeout: connectTimeoutSeconds,
    max: 5,
    idle_timeout: 20,
    ssl: sslOpt,
    connection: { application_name: "querydeck", statement_timeout: LIMITS.QUERY_TIMEOUT_MS },
    ...overrides,
  });
}
export type PgClient = ReturnType<typeof createPgClient>;

// Engine-specific SQLSTATE/code mapping; generic matching lives in @querydeck/core.
export const PG_ERROR_MAP: Record<string, string> = {
  "3D000": "database does not exist (check the database name in the URI)",
  "28P01": "password authentication failed (check user/password)",
  "28000": "invalid authorization (role may not exist)",
  "42501": "permission denied (role lacks the required privilege)",
  "57014": "query canceled (statement timeout exceeded)",
  ECONNREFUSED: "connection refused — is the host/port reachable?",
  ENOTFOUND: "host not found — check the hostname in the URI",
  ETIMEDOUT: "connection timed out — host may be unreachable or firewalled",
  ECONNRESET: "connection reset by peer — often a TLS/SSL mismatch",
  SSL_NOT_SUPPORTED: "server does not support SSL — try sslmode=disable",
};

export function testPgConnection(
  url: string,
  opts: PgClientOptions = {},
): Promise<ProbeResult<{ user?: string; version?: string }>> {
  return probeConnection({
    create: () => createPgClient(url, opts),
    run: async (sql) => {
      const rows = (await sql`SELECT current_user AS user, version() AS version`) as unknown as {
        user: string;
        version: string;
      }[];
      return { user: rows[0]?.user, version: String(rows[0]?.version ?? "").slice(0, 80) };
    },
    close: (sql) => sql.end({ timeout: 5 }),
    mapError: (err) => mapConnectionError(err, PG_ERROR_MAP),
  });
}
