// Approvals + elevation grants (v2). The local human approves/denies; agents create
// pending requests via MCP. Every decision is audited.
import type { Context } from "hono";
import {
  HUMAN_ACTOR,
  QueryDeckError,
  createApprovalRequest,
  decideApproval,
  getAgentPublic,
  getApproval,
  getGrantByRequest,
  listApprovals,
  listGrants,
  logQuery,
  openDb,
  revokeGrant,
  toApprovalPublic,
  toGrantPublic,
} from "@querydeck/core";
import { ApprovalDecisionSchema, ApprovalListQuerySchema, RequestElevationSchema } from "@querydeck/types/zod";
import { parseBody, parseQuery } from "../http.js";

const db = openDb();

export async function listApprovalsHandler(c: Context) {
  const { status } = parseQuery(c, ApprovalListQuerySchema);
  return c.json(listApprovals(db, status).map(toApprovalPublic));
}

export async function getApprovalHandler(c: Context) {
  const req = getApproval(db, c.req.param("id")!);
  if (!req) throw new QueryDeckError("approval request not found", "APPROVAL_NOT_FOUND", 404);
  return c.json(toApprovalPublic(req));
}

export async function approveApprovalHandler(c: Context) {
  const { reason } = await parseBody(c, ApprovalDecisionSchema);
  const req = decideApproval(db, c.req.param("id")!, "approved", HUMAN_ACTOR.id, reason);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: req.workspace_id,
    operation: `approve:${req.kind}:${req.id}`,
    policy_decision: "n/a",
    status: "success",
    summary: reason ?? "approved",
    break_glass: req.kind === "elevate",
  });
  return c.json(toApprovalPublic(req));
}

export async function denyApprovalHandler(c: Context) {
  const { reason } = await parseBody(c, ApprovalDecisionSchema);
  const req = decideApproval(db, c.req.param("id")!, "denied", HUMAN_ACTOR.id, reason);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: req.workspace_id,
    operation: `deny:${req.kind}:${req.id}`,
    policy_decision: "n/a",
    status: "success",
    summary: reason ?? "denied",
  });
  return c.json(toApprovalPublic(req));
}

/** Human-granted elevation: create + approve in one step. */
export async function grantElevationHandler(c: Context) {
  const agentId = c.req.param("id")!;
  const agent = getAgentPublic(db, agentId);
  if (!agent) throw new QueryDeckError("agent not found", "AGENT_NOT_FOUND", 404);
  const body = await parseBody(c, RequestElevationSchema);
  if (!agent.workspaceIds.includes(body.workspaceId)) {
    throw new QueryDeckError("agent is not bound to workspace", "WORKSPACE_NOT_BOUND", 400);
  }
  const req = createApprovalRequest(db, {
    kind: "elevate",
    agentId,
    workspaceId: body.workspaceId,
    payload: { ops: body.ops, scopes: body.scopes ?? [], ttlSeconds: body.ttlSeconds ?? 900 },
    ttlSeconds: body.ttlSeconds ?? 900,
  });
  decideApproval(db, req.id, "approved", HUMAN_ACTOR.id, body.reason);
  const grant = getGrantByRequest(db, req.id);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: body.workspaceId,
    operation: `grant_elevation:${agentId}`,
    policy_decision: "n/a",
    status: "success",
    summary: `ops=${body.ops.join(",")} ttl=${body.ttlSeconds ?? 900}s`,
    break_glass: true,
  });
  return c.json(grant ? toGrantPublic(grant) : null, 201);
}

export async function listGrantsHandler(c: Context) {
  return c.json(listGrants(db, { activeOnly: true }).map(toGrantPublic));
}

export async function revokeGrantHandler(c: Context) {
  const ok = revokeGrant(db, c.req.param("id")!);
  if (!ok) throw new QueryDeckError("grant not found or already revoked", "GRANT_NOT_FOUND", 404);
  return c.json({ revoked: true });
}
