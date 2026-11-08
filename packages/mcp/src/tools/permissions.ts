import { getWorkspace } from "@dbhub/core";
import { db, type AgentCtx, sqlPolicy, mongoPolicy } from "./context.js";

export function getPermissions(ctx: AgentCtx) {
  const agent = ctx.agent;
  const detail = agent.workspaceIds.map((wid) => {
    const w = getWorkspace(db, wid);
    const policy = w?.engine === "postgres" ? sqlPolicy(agent, wid) : mongoPolicy(agent, wid);
    return { workspaceId: wid, name: (w as any)?.name, engine: (w as any)?.engine, policy };
  });
  return JSON.stringify({ agent: { id: agent.id, name: agent.name }, workspaces: detail, limits: { note: "row/doc caps, byte caps, timeouts, and rate limits enforced server-side" } });
}
