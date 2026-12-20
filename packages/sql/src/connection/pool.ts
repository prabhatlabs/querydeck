// Pooled PostgreSQL clients — shared ConnectionCache from core (config-change
// detection + invalidation on workspace update/delete; the old Map ignored URI
// changes and leaked pools forever). The workspace SSL mode is now honored here,
// not just in the test-connection path.
import { ConnectionCache, registerConnectionInvalidator, mapConnectionError, sha256Hex } from "@querydeck/core";
import type { SslMode, TlsConfig } from "@querydeck/types";
import { createPgClient, PG_ERROR_MAP, type PgClient } from "./client.js";

const cache = new ConnectionCache<PgClient>((c) => c.end({ timeout: 5 }));
registerConnectionInvalidator("postgres", (workspaceId) => cache.invalidate(workspaceId));

export function getClientForWorkspace(
  workspaceId: string,
  connectionUri: string,
  ssl?: SslMode,
  connectTimeoutMs?: number | null,
  tls?: TlsConfig | null,
): PgClient {
  const tlsKey = tls ? sha256Hex(JSON.stringify(tls)) : "none";
  return cache.get(
    workspaceId,
    `${connectionUri}|${ssl ?? "auto"}|${connectTimeoutMs ?? "default"}|${tlsKey}`,
    () => createPgClient(connectionUri, { ssl, connectTimeoutMs, tls }),
  );
}

/** Health ping over the POOLED client (the UI polls this; it used to open a fresh connection every 30s). */
export async function pingPgConnection(
  workspaceId: string,
  connectionUri: string,
  ssl?: SslMode,
  connectTimeoutMs?: number | null,
  tls?: TlsConfig | null,
): Promise<{ ok: boolean; error?: string }> {
  const client = getClientForWorkspace(workspaceId, connectionUri, ssl, connectTimeoutMs, tls);
  try {
    await client`SELECT 1`;
    return { ok: true };
  } catch (err) {
    // Drop the cached client so the next attempt reconnects.
    cache.invalidate(workspaceId);
    return { ok: false, error: mapConnectionError(err, PG_ERROR_MAP) };
  }
}
