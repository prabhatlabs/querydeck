// MongoDB slice (spec §8). Official driver. Structured JSON only — no shell JS.
import { MongoClient } from "mongodb";

export function createMongoClient(url: string) {
  return new MongoClient(url, { serverSelectionTimeoutMS: 3000, connectTimeoutMS: 3000 });
}

// Aggregation stages that must be blocked/gated (spec §8.4).
export const BLOCKED_STAGES = new Set(["$out", "$merge", "$where", "$function", "$accumulator"]);

// Mongo allows $out/$merge only in some contexts; they write. Any stage starting with those is blocked.
export const BLOCKED_PREFIXES = ["$out", "$merge"];

const clients = new Map<string, MongoClient>();

export function getMongoClientForWorkspace(workspaceId: string, connectionUri: string): MongoClient {
  let c = clients.get(workspaceId);
  if (!c) {
    c = createMongoClient(connectionUri);
    clients.set(workspaceId, c);
  }
  return c;
}

export async function testMongoConnection(url: string): Promise<{ ok: boolean; version?: string; error?: string }> {
  const client = createMongoClient(url);
  try {
    await client.connect();
    const info: any = await client.db("admin").admin().serverInfo();
    await client.close();
    return { ok: true, version: String(info.version ?? "unknown") };
  } catch (e: any) {
    await client.close().catch(() => {});
    return { ok: false, error: e.message };
  }
}
