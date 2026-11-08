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
