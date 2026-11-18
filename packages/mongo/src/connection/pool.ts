import { createMongoClient } from "./client.js";

const clients = new Map<string, ReturnType<typeof createMongoClient>>();

export function getMongoClientForWorkspace(workspaceId: string, connectionUri: string) {
  let c = clients.get(workspaceId);
  if (!c) {
    c = createMongoClient(connectionUri);
    clients.set(workspaceId, c);
  }
  return c;
}

export async function pingMongoConnection(
  workspaceId: string,
  connectionUri: string,
): Promise<{ ok: boolean; error?: string }> {
  const client = getMongoClientForWorkspace(workspaceId, connectionUri);
  try {
    await client.db("admin").command({ ping: 1 });
    return { ok: true };
  } catch (e: any) {
    // Drop the cached client so the next attempt reconnects.
    const cached = clients.get(workspaceId);
    if (cached === client) clients.delete(workspaceId);
    await client.close().catch(() => {});
    const msg = String(e?.message ?? e);
    const friendly =
      /authentication failed/i.test(msg) ? "authentication failed" :
      /ENOTFOUND|getaddrinfo/i.test(msg) ? "host not found" :
      /timed out|server selection/i.test(msg) ? "connection timed out" :
      /SSL|TLS/i.test(msg) ? "TLS/SSL error" :
      null;
    return { ok: false, error: friendly ? `${friendly} (${msg})` : msg };
  }
}
