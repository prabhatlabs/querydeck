// MongoDB slice (spec §8). Official driver. Structured JSON only — no shell JS.
// Cloud (Atlas) requires TLS; enable it when the URI uses mongodb+srv or ssl=true.
import { MongoClient } from "mongodb";

import type { SslMode } from "@dbhub/types";
export interface MongoClientOptions { tls?: boolean; ssl?: SslMode }

export function createMongoClient(url: string, opts: MongoClientOptions = {}) {
  const srv = url.startsWith("mongodb+srv://");
  const tls = opts.tls ?? srv ?? /ssl=true/i.test(url);
  return new MongoClient(url, { serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000, tls });
}

export const BLOCKED_STAGES = new Set(["$out", "$merge", "$where", "$function", "$accumulator"]);
export const BLOCKED_PREFIXES = ["$out", "$merge"];

export async function testMongoConnection(url: string, opts: MongoClientOptions = {}): Promise<{ ok: boolean; version?: string; error?: string }> {
  const client = createMongoClient(url, opts);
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
