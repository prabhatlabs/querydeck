// Shared tool context. The pipeline (binding → rate limit → policy → limits → log)
// lives in the ENGINE SERVICES now — tools just pass the agent actor, so REST and
// MCP are structurally identical paths (spec §4.3).
import { openDb, type AgentPublic } from "@querydeck/core";
import type { Actor } from "@querydeck/types";

export const db = openDb();

export interface AgentCtx {
  agent: AgentPublic;
}

export function actorOf(ctx: AgentCtx): Actor {
  return { type: "agent", id: ctx.agent.id };
}
