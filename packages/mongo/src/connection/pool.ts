// Pooled MongoDB clients — shared ConnectionCache from core (config-change detection
// + invalidation on workspace update/delete). SSL mode and TLS material are honored for
// pooled clients, not just the test path.
import { ConnectionCache, registerConnectionInvalidator, mapConnectionError, sha256Hex } from "@querydeck/core";
import type { SslMode, TlsConfig } from "@querydeck/types";
import { createMongoClient, type MongoClientHandle } from "./client.js";

const cache = new ConnectionCache<MongoClientHandle>((c) => c.close());
registerConnectionInvalidator("mongodb", (workspaceId) => cache.invalidate(workspaceId));

export function getClientForWorkspace(
  workspaceId: string,
  connectionUri: string,
  ssl?: SslMode,
  connectTimeoutMs?: number | null,
  tls?: TlsConfig | null,
): MongoClientHandle {
  const tlsKey = tls ? sha256Hex(JSON.stringify(tls)) : "none";
  return cache.get(
    workspaceId,
    `${connectionUri}|${ssl ?? "auto"}|${connectTimeoutMs ?? "default"}|${tlsKey}`,
    () => createMongoClient(connectionUri, { ssl, connectTimeoutMs, tls }),
  );
}

export async function pingMongoConnection(
  workspaceId: string,
  connectionUri: string,
  ssl?: SslMode,
  connectTimeoutMs?: number | null,
  tls?: TlsConfig | null,
): Promise<{ ok: boolean; error?: string }> {
  const client = getClientForWorkspace(workspaceId, connectionUri, ssl, connectTimeoutMs, tls);
  try {
    await client.db("admin").command({ ping: 1 });
    return { ok: true };
  } catch (err) {
    // Drop the cached client so the next attempt reconnects.
    cache.invalidate(workspaceId);
    return { ok: false, error: mapConnectionError(err) };
  }
}
