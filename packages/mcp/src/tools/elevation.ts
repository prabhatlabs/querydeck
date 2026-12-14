// MCP elevation tools (v3). Agents self-serve extra access: the request is checked
// against the policy's `elevated` envelope and, if it fits, a time-boxed grant is
// minted immediately. There is no approval queue and no human in the loop — the
// policy is the only gate.
import { QueryDeckError, getAgentWorkspaces, listGrants, mintElevationGrant, toGrantPublic } from "@querydeck/core";
import { db, type AgentCtx } from "./context.js";

function resolveBoundWorkspace(ctx: AgentCtx, ref: string): { id: string; engine: "postgres" | "mongodb" } {
  const bound = getAgentWorkspaces(db, ctx.agent.id);
  const byId = bound.find((w) => w.id === ref);
  if (byId) return { id: byId.id, engine: byId.engine };
  const byName = bound.filter((w) => w.name.toLowerCase() === ref.toLowerCase());
  if (byName.length === 1) return { id: byName[0]!.id, engine: byName[0]!.engine };
  throw QueryDeckError.blocked(
    `workspace "${ref}" is not a bound workspace — call list_workspaces for the id`,
    "WORKSPACE_NOT_BOUND",
    403,
  );
}

export const elevationTools = {
  /**
   * Request elevated access. Succeeds immediately when the agent's policy envelope
   * covers the requested ops and scopes; the grant expires on its own.
   */
  async request_elevation(
    ctx: AgentCtx,
    args: {
      workspace: string;
      ops: string[];
      scopes?: Array<{ schema?: string; table?: string; db?: string; collection?: string }>;
      reason?: string;
      ttlSeconds?: number;
    },
  ) {
    const workspace = resolveBoundWorkspace(ctx, args.workspace);
    const grant = mintElevationGrant(db, {
      agentId: ctx.agent.id,
      workspaceId: workspace.id,
      engine: workspace.engine,
      ops: args.ops,
      scopes: args.scopes ?? [],
      ttlSeconds: args.ttlSeconds,
      grantedBy: ctx.agent.id,
    });
    return JSON.stringify({
      ...toGrantPublic(grant),
      note: "Elevation granted by your policy envelope. It expires automatically — call it again if you still need it.",
    });
  },

  /** Read-only: the agent's own active elevation grants. */
  async list_my_grants(ctx: AgentCtx) {
    const mine = listGrants(db, { agentId: ctx.agent.id, activeOnly: true });
    return JSON.stringify(mine.map(toGrantPublic));
  },
};
