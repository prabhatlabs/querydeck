// MongoDB slice (spec §8). Official driver. Structured JSON only — no shell JS.
// Cloud (Atlas) requires TLS; enable it when the URI uses mongodb+srv or ssl=true.
// The workspace SSL mode is honored: disable→off, require→on, prefer→URI/heuristic.
import { MongoClient } from "mongodb";
import { mapConnectionError, parseConnectionUri, probeConnection, type ProbeResult } from "@querydeck/core";
import type { SslMode } from "@querydeck/types";

export interface MongoClientOptions {
  ssl?: SslMode;
  /** Per-workspace connection timeout in ms; null/undefined uses the 10s default. */
  connectTimeoutMs?: number | null;
}

export function createMongoClient(url: string, opts: MongoClientOptions = {}) {
  const parsed = parseConnectionUri(url);
  const sslFlag = parsed.searchParams.ssl ?? parsed.searchParams.tls;
  const tlsFromParam = sslFlag !== undefined ? /^(true|1)$/i.test(sslFlag) : undefined;
  const tlsFromSslMode = opts.ssl === "disable" ? false : opts.ssl === "require" ? true : undefined;
  const srv = parsed.protocol === "mongodb+srv";
  const tls = tlsFromSslMode ?? tlsFromParam ?? srv;
  // Driver itself percent-decodes user/pass/db; passing the trimmed raw keeps
  // SRV + multi-host handling inside the driver, while `parsed` (decoded) is
  // available for callers that need host/db/searchParams without re-parsing.
  const connectTimeoutMs = opts.connectTimeoutMs ?? 10000;
  return new MongoClient(parsed.raw, {
    serverSelectionTimeoutMS: connectTimeoutMs,
    connectTimeoutMS: connectTimeoutMs,
    tls,
  });
}

export type MongoClientHandle = ReturnType<typeof createMongoClient>;

export function testMongoConnection(
  url: string,
  opts: MongoClientOptions = {},
): Promise<ProbeResult<{ version?: string }>> {
  return probeConnection({
    create: () => createMongoClient(url, opts),
    run: async (client) => {
      await client.connect();
      const info = await client.db("admin").admin().serverInfo();
      return { version: String(info.version ?? "unknown") };
    },
    close: (client) => client.close(),
    mapError: (err) => mapConnectionError(err),
  });
}
