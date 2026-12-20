// MongoDB slice (spec §8). Official driver. Structured JSON only — no shell JS.
// Cloud (Atlas) requires TLS; enable it when the URI uses mongodb+srv or ssl=true.
// The workspace SSL mode is honored: disable→off, require→on, prefer→URI/heuristic.
import { MongoClient } from "mongodb";
import { mapConnectionError, parseConnectionUri, probeConnection, tlsMaterial, type ProbeResult } from "@querydeck/core";
import type { SslMode, TlsConfig } from "@querydeck/types";

export interface MongoClientOptions {
  ssl?: SslMode;
  /** Per-workspace connection timeout in ms; null/undefined uses the 10s default. */
  connectTimeoutMs?: number | null;
  /** CA certificate and optional client certificate/key (PEM). */
  tls?: TlsConfig | null;
}

export function createMongoClient(url: string, opts: MongoClientOptions = {}) {
  const parsed = parseConnectionUri(url);
  const sslFlag = parsed.searchParams.ssl ?? parsed.searchParams.tls;
  const tlsFromParam = sslFlag !== undefined ? /^(true|1)$/i.test(sslFlag) : undefined;
  const tlsFromSslMode = opts.ssl === "disable" ? false : opts.ssl === undefined || opts.ssl === "prefer" ? undefined : true;
  const srv = parsed.protocol === "mongodb+srv";
  const tls = tlsFromSslMode ?? tlsFromParam ?? srv;
  // verify-ca checks the chain but not the hostname; every other TLS mode keeps the driver's checks.
  const hostnameCheck = opts.ssl === "verify-ca" ? { tlsAllowInvalidHostnames: true } : {};
  // Driver itself percent-decodes user/pass/db; passing the trimmed raw keeps
  // SRV + multi-host handling inside the driver, while `parsed` (decoded) is
  // available for callers that need host/db/searchParams without re-parsing.
  const connectTimeoutMs = opts.connectTimeoutMs ?? 10000;
  return new MongoClient(parsed.raw, {
    serverSelectionTimeoutMS: connectTimeoutMs,
    connectTimeoutMS: connectTimeoutMs,
    tls,
    ...tlsMaterial(opts.tls),
    ...hostnameCheck,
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
