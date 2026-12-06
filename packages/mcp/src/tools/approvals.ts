// MCP approval tools (v2). Agents can only CREATE pending requests and read their own
// status; the human decides in the UI. Nothing here grants access by itself.
import {
  QueryDeckError,
  createApprovalRequest,
  getAgentWorkspaces,
  listApprovals,
  toApprovalPublic,
} from "@querydeck/core";
import { db, type AgentCtx } from "./context.js";

function resolveBoundWorkspace(ctx: AgentCtx, ref: string): string {
  const bound = getAgentWorkspaces(db, ctx.agent.id);
  const byId = bound.find((w) => w.id === ref);
  if (byId) return byId.id;
  const byName = bound.filter((w) => w.name.toLowerCase() === ref.toLowerCase());
  if (byName.length === 1) return byName[0]!.id;
  throw QueryDeckError.blocked(
    `workspace "${ref}" is not an approved binding — call list_workspaces for the id`,
    "WORKSPACE_NOT_BOUND",
    403,
  );
}

export const approvalTools = {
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
    const workspaceId = resolveBoundWorkspace(ctx, args.workspace);
    const request = createApprovalRequest(db, {
      kind: "elevate",
      agentId: ctx.agent.id,
      workspaceId,
      payload: { ops: args.ops, scopes: args.scopes ?? [], ttlSeconds: args.ttlSeconds ?? 900 },
      ttlSeconds: args.ttlSeconds ?? 900,
    });
    return JSON.stringify({
      ...toApprovalPublic(request),
      note: "Pending human approval. Poll list_my_approvals; the grant activates automatically when approved.",
    });
  },

  async request_write_confirm(
    ctx: AgentCtx,
    args: { workspace: string; payload: unknown; reason?: string; ttlSeconds?: number },
  ) {
    const workspaceId = resolveBoundWorkspace(ctx, args.workspace);
    const request = createApprovalRequest(db, {
      kind: "write_confirm",
      agentId: ctx.agent.id,
      workspaceId,
      payload: args.payload,
      ttlSeconds: args.ttlSeconds ?? 300,
    });
    return JSON.stringify({
      ...toApprovalPublic(request),
      note: "After approval, retry the IDENTICAL write payload once. The confirmation is single-use.",
    });
  },

  async list_my_approvals(ctx: AgentCtx) {
    const mine = listApprovals(db).filter((r) => r.agent_id === ctx.agent.id);
    return JSON.stringify(mine.map(toApprovalPublic));
  },
};
