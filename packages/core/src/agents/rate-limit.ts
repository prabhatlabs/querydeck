// Per-actor rate limiting (in-memory, spec §9.4) + blocked-auth audit helper.
import type { Db } from "../db/client.js";
import { logQuery } from "../db/log.js";

const rate = new Map<string, number[]>();

export function checkRateLimit(actorId: string, perMinute = 120): boolean {
  const now = Date.now();
  const hits = (rate.get(actorId) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= perMinute) return false;
  hits.push(now);
  rate.set(actorId, hits);
  return true;
}

/** Audit log for refusals that happen OUTSIDE an operation context (e.g. bad MCP token). */
export function logBlocked(
  db: Db,
  agentId: string,
  workspaceId: string | null,
  operation: string,
  reason: string,
): void {
  logQuery(db, {
    actor_type: "agent",
    actor_id: agentId,
    workspace_id: workspaceId,
    operation,
    policy_decision: "blocked",
    status: "blocked",
    summary: reason,
  });
}
