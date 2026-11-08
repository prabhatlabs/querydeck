import type { openDb } from "../db/client.js";
import { logQuery } from "../db/log.js";

const rate = new Map<string, number[]>();

export function checkRateLimit(agentId: string, perMinute = 120): boolean {
  const now = Date.now();
  const hits = (rate.get(agentId) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= perMinute) return false;
  hits.push(now);
  rate.set(agentId, hits);
  return true;
}

export function logBlocked(db: ReturnType<typeof openDb>, agentId: string, workspaceId: string | null, operation: string, reason: string) {
  logQuery(db, { actor_type: "agent", actor_id: agentId, workspace_id: workspaceId, operation, policy_decision: "blocked", status: "blocked", summary: reason });
}
