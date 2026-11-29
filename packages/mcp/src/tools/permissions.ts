// get_permissions tool — effective per-workspace policies + the limits actually enforced.
import { LIMITS, getEffectivePermissions } from "@querydeck/core";
import { db, type AgentCtx } from "./context.js";

export function getPermissions(ctx: AgentCtx): string {
  const eff = getEffectivePermissions(db, ctx.agent.id);
  return JSON.stringify({
    agent: { id: ctx.agent.id, name: ctx.agent.name },
    workspaces: eff?.workspaces ?? [],
    limits: {
      global: LIMITS,
      note: "effective limits = min(global caps, per-workspace policy.limits); enforced server-side on every operation",
    },
  });
}
