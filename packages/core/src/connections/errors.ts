// Shared connection-error normalization. The same auth/DNS/timeout/TLS regex chain
// used to be copied three times (twice inside the mongo slice alone). Engine-specific
// code maps (e.g. PG SQLSTATE codes) are passed in; the generic matching lives here.

export function mapConnectionError(err: unknown, codeMap?: Record<string, string>): string {
  const e = err as { code?: string | number; message?: string } | null;
  const msg = String(e?.message ?? err);
  const code = typeof e?.code === "string" ? e.code : undefined;
  const friendly = (code !== undefined ? codeMap?.[code] : undefined) ?? matchGeneric(msg);
  return friendly ? `${friendly} (${msg})` : msg;
}

function matchGeneric(msg: string): string | null {
  if (/authentication failed|password authentication|invalid authorization/i.test(msg))
    return "authentication failed — check user/password";
  if (/ENOTFOUND|getaddrinfo/i.test(msg)) return "host not found — check the hostname in the URI";
  if (/ECONNREFUSED/i.test(msg)) return "connection refused — is the host/port reachable?";
  if (/timed out|server selection|ETIMEDOUT/i.test(msg))
    return "connection timed out — host may be unreachable or firewalled";
  if (/ECONNRESET/i.test(msg)) return "connection reset by peer — often a TLS/SSL mismatch";
  if (/SSL|TLS/i.test(msg)) return "TLS/SSL error — verify the connection string";
  return null;
}
