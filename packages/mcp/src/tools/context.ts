// Shared tool context: resolve agent → check binding → rate-limit → policy helpers.
import { openDb, logQuery, getWorkspace, getConnectionUri, getPolicy, checkRateLimit, logBlocked, type AgentPublic, type SqlPolicy, type MongoPolicy } from "@dbhub/core";

export const db = openDb();

export interface AgentCtx { agent: AgentPublic }

export function boundWorkspace(agent: AgentPublic, workspaceId: string) {
  if (!agent.workspaceIds.includes(workspaceId)) {
    logBlocked(db, agent.id, workspaceId, `mcp:workspace_check`, `agent not bound to workspace ${workspaceId}`);
    throw Object.assign(new Error(`agent ${agent.id} is not bound to workspace ${workspaceId}`), { code: "WORKSPACE_NOT_BOUND" });
  }
  const w = getWorkspace(db, workspaceId);
  if (!w) throw Object.assign(new Error(`workspace ${workspaceId} not found`), { code: "WORKSPACE_NOT_FOUND" });
  const uri = getConnectionUri(db, workspaceId);
  if (!uri) throw Object.assign(new Error(`workspace ${workspaceId} has no saved URI`), { code: "NO_URI" });
  return { w, uri };
}

export function rateCheck(agent: AgentPublic) {
  if (!checkRateLimit(agent.id)) {
    logBlocked(db, agent.id, null, "mcp:rate_limit", "rate limit exceeded (120/min)");
    throw Object.assign(new Error("rate limit exceeded (120/minute) — retry shortly"), { code: "RATE_LIMITED" });
  }
}

export function sqlPolicy(agent: AgentPublic, workspaceId: string): SqlPolicy {
  return getPolicy<SqlPolicy>(db, agent.id, workspaceId) ?? { operations: { read: true, insert: false, update: false, delete: false, ddl: false }, limits: { maxRows: 1000, maxBytes: 5_000_000, timeoutMs: 30_000 } };
}

export function mongoPolicy(agent: AgentPublic, workspaceId: string): MongoPolicy {
  return getPolicy<MongoPolicy>(db, agent.id, workspaceId) ?? { operations: { find: true, aggregate: true, insert: false, update: false, delete: false }, limits: { maxDocs: 1000, maxBytes: 5_000_000, timeoutMs: 30_000 } };
}

export { logBlocked, logQuery };
