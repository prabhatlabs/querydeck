// Pooled MongoDB clients — shared ConnectionCache from core (config-change detection
// + invalidation on workspace update/delete). SSL mode is honored for pooled clients,
// not just the test path.
import { ConnectionCache, registerConnectionInvalidator, mapConnectionError } from "@querydeck/core";
import type { SslMode } from "@querydeck/types";
import { createMongoClient, type MongoClientHandle } from "./client.js";

const cache = new ConnectionCache<MongoClientHandle>((c) => c.close());
registerConnectionInvalidator("mongodb", (workspaceId) => cache.invalidate(workspaceId));

export function getClientForWorkspace(workspaceId: string, connectionUri: string, ssl?: SslMode): MongoClientHandle {
  return cache.get(workspaceId, `${connectionUri}|${ssl ?? "auto"}`, () => createMongoClient(connectionUri, { ssl }));
}

export async function pingMongoConnection(
  workspaceId: string,
  connectionUri: string,
  ssl?: SslMode,
): Promise<{ ok: boolean; error?: string }> {
  const client = getClientForWorkspace(workspaceId, connectionUri, ssl);
  try {
    await client.db("admin").command({ ping: 1 });
    return { ok: true };
  } catch (err) {
    // Drop the cached client so the next attempt reconnects.
    cache.invalidate(workspaceId);
    return { ok: false, error: mapConnectionError(err) };
  }
}
