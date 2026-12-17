// Agent controllers (spec §9.2, §12.1). Policies are VALIDATED against the workspace
// engine's schema before storage (the old handler stored any JSON object).
import type { Context } from "hono";
import {
  openDb,
  logQuery,
  HUMAN_ACTOR,
  QueryDeckError,
  createAgent,
  listAgents,
  getAgentPublic,
  revokeAgent,
  reactivateAgent,
  deleteAgent,
  getAgentToken,
  rotateAgentToken,
  requireWorkspace,
  setWorkspaceBinding,
  setPolicy,
  getEffectivePermissions,
  normalizePolicyInput,
} from "@querydeck/core";
import { CreateAgentSchema, SetBindingSchema, SqlPolicySchema, MongoPolicySchema } from "@querydeck/types/zod";
import { parseBody } from "../http.js";

const db = openDb();

export async function listAgentsHandler(c: Context) {
  return c.json(listAgents(db));
}

export async function createAgentHandler(c: Context) {
  const input = await parseBody(c, CreateAgentSchema);
  const { agent, token } = createAgent(db, input.name, input.workspaceIds);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: null,
    operation: `create_agent:${agent.id}`,
    policy_decision: "n/a",
    status: "success",
    summary: `${agent.workspaceIds.length} workspaces bound`,
  });
  return c.json({ agent, token }, 201);
}

export async function revokeAgentHandler(c: Context) {
  const id = c.req.param("id")!;
  const ok = revokeAgent(db, id);
  if (!ok) throw new QueryDeckError("agent not found or already revoked", "NOT_FOUND_OR_REVOKED", 404);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: null,
    operation: `revoke_agent:${id}`,
    policy_decision: "n/a",
    status: "success",
    summary: "revoked (immediate)",
  });
  return c.json({ revoked: true });
}

export async function reactivateAgentHandler(c: Context) {
  const id = c.req.param("id")!;
  const ok = reactivateAgent(db, id);
  if (!ok) throw new QueryDeckError("agent not found or not revoked", "NOT_FOUND_OR_ACTIVE", 404);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: null,
    operation: `reactivate_agent:${id}`,
    policy_decision: "n/a",
    status: "success",
    summary: "revocation cleared",
  });
  return c.json({ revoked: false, reactivated: true });
}

export async function deleteAgentHandler(c: Context) {
  const id = c.req.param("id")!;
  const ok = deleteAgent(db, id);
  if (!ok) throw new QueryDeckError("agent not found", "AGENT_NOT_FOUND", 404);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: null,
    operation: `delete_agent:${id}`,
    policy_decision: "n/a",
    status: "success",
    summary: "profile deleted",
  });
  return c.json({ deleted: true });
}

/** Stored token for the signed-in human. Never logged. */
export async function getAgentTokenHandler(c: Context) {
  const token = getAgentToken(db, c.req.param("id")!);
  return c.json({ token });
}

export async function rotateAgentTokenHandler(c: Context) {
  const id = c.req.param("id")!;
  const token = rotateAgentToken(db, id);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: null,
    operation: `rotate_agent_token:${id}`,
    policy_decision: "n/a",
    status: "success",
    summary: "token rotated (previous token invalidated)",
  });
  return c.json({ token });
}

export async function setBindingHandler(c: Context) {
  const id = c.req.param("id")!;
  const { workspaceIds } = await parseBody(c, SetBindingSchema);
  setWorkspaceBinding(db, id, workspaceIds);
  return c.json(getAgentPublic(db, id));
}

export async function getPermissionsHandler(c: Context) {
  const eff = getEffectivePermissions(db, c.req.param("id")!);
  if (!eff) throw new QueryDeckError("agent not found", "AGENT_NOT_FOUND", 404);
  return c.json(eff);
}

export async function setPolicyHandler(c: Context) {
  const agentId = c.req.param("id")!;
  const workspaceId = c.req.param("workspaceId")!;
  const agent = getAgentPublic(db, agentId);
  if (!agent) throw new QueryDeckError("agent not found", "AGENT_NOT_FOUND", 404);
  if (!agent.workspaceIds.includes(workspaceId)) {
    throw new QueryDeckError(`agent ${agentId} is not bound to workspace ${workspaceId}`, "WORKSPACE_NOT_BOUND", 400);
  }
  const w = requireWorkspace(db, workspaceId);
  const schema = w.engine === "postgres" ? SqlPolicySchema : MongoPolicySchema;
  const raw = await c.req.json().catch(() => null);
  const parsed = schema.safeParse(normalizePolicyInput(w.engine, raw));
  if (!parsed.success) {
    throw new QueryDeckError("invalid policy", "INVALID_POLICY", 400, { issues: parsed.error.issues });
  }
  setPolicy(db, agentId, workspaceId, parsed.data);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: workspaceId,
    operation: `set_policy:${agentId}`,
    policy_decision: "n/a",
    status: "success",
    summary: "policy updated",
  });
  return c.json({ ok: true });
}
