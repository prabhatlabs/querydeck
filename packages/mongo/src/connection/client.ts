// MongoDB slice (spec §8). Official driver. Structured JSON only — no shell JS.
// Cloud (Atlas) requires TLS; enable it when the URI uses mongodb+srv or ssl=true.
import { MongoClient } from "mongodb";

import { parseConnectionUri } from "@dbhub/core";
import type { SslMode } from "@dbhub/types";
export interface MongoClientOptions { tls?: boolean; ssl?: SslMode }

export function createMongoClient(url: string, opts: MongoClientOptions = {}) {
  const parsed = parseConnectionUri(url);
  const sslFlag = parsed.searchParams.ssl ?? parsed.searchParams.tls;
  const tlsFromParam = sslFlag !== undefined ? /^(true|1)$/i.test(sslFlag) : undefined;
  const tlsFromSslMode = opts.ssl !== undefined ? opts.ssl !== "disable" : undefined;
  const srv = parsed.protocol === "mongodb+srv";
  const tls = opts.tls ?? tlsFromSslMode ?? tlsFromParam ?? srv;
  // Driver itself percent-decodes user/pass/db; passing the trimmed raw keeps
  // SRV + multi-host handling inside the driver, while `parsed` (decoded) is
  // available for callers that need host/db/searchParams without re-parsing.
  return new MongoClient(parsed.raw, { serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000, tls });
}

export const BLOCKED_STAGES = new Set(["$out", "$merge", "$where", "$function", "$accumulator"]);
export const BLOCKED_PREFIXES = ["$out", "$merge"];

export async function testMongoConnection(url: string, opts: MongoClientOptions = {}): Promise<{ ok: boolean; version?: string; error?: string }> {
  let client: ReturnType<typeof createMongoClient>;
  try {
    client = createMongoClient(url, opts);
  } catch (e: any) {
    return { ok: false, error: e?.message ?? String(e) };
  }
  try {
    await client.connect();
    const info: any = await client.db("admin").admin().serverInfo();
    await client.close();
    return { ok: true, version: String(info.version ?? "unknown") };
  } catch (e: any) {
    await client.close().catch(() => {});
    const msg = String(e?.message ?? e);
    const friendly =
      /authentication failed/i.test(msg) ? "authentication failed — check user/password" :
      /ENOTFOUND|getaddrinfo/i.test(msg) ? "host not found — check the hostname" :
      /timed out|server selection/i.test(msg) ? "connection timed out — check network/firewall/whitelist" :
      /SSL|TLS/i.test(msg) ? "TLS/SSL error — verify the connection string" :
      null;
    return { ok: false, error: friendly ? `${friendly} (${msg})` : msg };
  }
}
