// Agent controllers (spec §9.2, §12.1, Phases 3/4).
import type { Context } from "hono";
import {
  openDb, logQuery,
  createAgent, listAgents, getAgentPublic, revokeAgent,
  setWorkspaceBinding, getPolicy, setPolicy, getEffectivePermissions,
} from "@dbhub/core";
import { z } from "zod";

const db = openDb();

export async function listAgentsHandler(c: Context) {
  return c.json(listAgents(db));
}

export async function createAgentHandler(c: Context) {
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({ name: z.string().min(1).max(64), workspaceIds: z.array(z.string()).default([]) }).safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);
  try {
    const { agent, token } = createAgent(db, parsed.data.name, parsed.data.workspaceIds);
    logQuery(db, { actor_type: "human", actor_id: "local", workspace_id: null, operation: `create_agent:${agent.id}`, policy_decision: "n/a", status: "success", summary: `${agent.workspaceIds.length} workspaces bound` });
    return c.json({ agent, token }, 201);
  } catch (e: any) {
    return c.json({ error: e.message }, 400);
  }
}

export async function revokeAgentHandler(c: Context) {
  const ok = revokeAgent(db, c.req.param("id")!);
  if (!ok) return c.json({ error: "not_found_or_already_revoked" }, 404);
  logQuery(db, { actor_type: "human", actor_id: "local", workspace_id: null, operation: `revoke_agent:${c.req.param("id")!}`, policy_decision: "n/a", status: "success", summary: "revoked (immediate)" });
  return c.json({ revoked: true });
}

export async function setBindingHandler(c: Context) {
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({ workspaceIds: z.array(z.string()) }).safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid" }, 400);
  setWorkspaceBinding(db, c.req.param("id")!, parsed.data.workspaceIds);
  return c.json(getAgentPublic(db, c.req.param("id")!));
}

export async function getPermissionsHandler(c: Context) {
  const eff = getEffectivePermissions(db, c.req.param("id")!);
  if (!eff) return c.json({ error: "not_found" }, 404);
  return c.json(eff);
}

export async function listPoliciesHandler(c: Context) {
  const agent = getAgentPublic(db, c.req.param("id")!);
  if (!agent) return c.json({ error: "not_found" }, 404);
  return c.json(agent.workspaceIds.map((wid) => ({ workspaceId: wid, policy: getPolicy(db, agent.id, wid) })));
}

export async function setPolicyHandler(c: Context) {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return c.json({ error: "invalid policy" }, 400);
  setPolicy(db, c.req.param("id")!, c.req.param("workspaceId")!, body);
  logQuery(db, { actor_type: "human", actor_id: "local", workspace_id: c.req.param("workspaceId")!, operation: `set_policy:${c.req.param("id")!}`, policy_decision: "n/a", status: "success", summary: "policy updated" });
  return c.json({ ok: true });
}
