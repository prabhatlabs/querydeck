import { createPgClient, type PgClient } from "./client.js";

const clients = new Map<string, PgClient>();

export function getClientForWorkspace(workspaceId: string, connectionUri: string): PgClient {
  let c = clients.get(workspaceId);
  if (!c) {
    c = createPgClient(connectionUri);
    clients.set(workspaceId, c);
  }
  return c;
}
