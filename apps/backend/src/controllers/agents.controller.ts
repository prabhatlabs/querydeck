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
  getWorkspace,
  setWorkspaceBinding,
  getPolicy,
  setPolicy,
  getEffectivePermissions,
} from "@querydeck/core";
import { CreateAgentSchema, SetBindingSchema, SqlPolicySchema, MongoPolicySchema } from "@querydeck/types/zod";
import type { AgentPolicy } from "@querydeck/types";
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

export async function listPoliciesHandler(c: Context) {
  const agent = getAgentPublic(db, c.req.param("id")!);
  if (!agent) throw new QueryDeckError("agent not found", "AGENT_NOT_FOUND", 404);
  return c.json(
    agent.workspaceIds.map((wid) => ({ workspaceId: wid, policy: getPolicy(db, agent.id, wid) as AgentPolicy | null })),
  );
}

export async function setPolicyHandler(c: Context) {
  const agentId = c.req.param("id")!;
  const workspaceId = c.req.param("workspaceId")!;
  const agent = getAgentPublic(db, agentId);
  if (!agent) throw new QueryDeckError("agent not found", "AGENT_NOT_FOUND", 404);
  if (!agent.workspaceIds.includes(workspaceId)) {
    throw new QueryDeckError(`agent ${agentId} is not bound to workspace ${workspaceId}`, "WORKSPACE_NOT_BOUND", 400);
  }
  const w = getWorkspace(db, workspaceId);
  if (!w) throw new QueryDeckError("workspace not found", "WORKSPACE_NOT_FOUND", 404);
  const policy = w.engine === "postgres" ? await parseBody(c, SqlPolicySchema) : await parseBody(c, MongoPolicySchema);
  setPolicy(db, agentId, workspaceId, policy);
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
