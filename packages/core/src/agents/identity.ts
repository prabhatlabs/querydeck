// Agent identity + tokens (spec §9.2). Tokens are SHA-256 hashed at rest, shown once.
// Agent ids are name-derived; duplicate names are rejected explicitly (the old
// INSERT OR REPLACE silently rotated tokens or died on an FK constraint).
import { randomBytes } from "node:crypto";
import type { AgentPublic, AgentRow, AgentWorkspace } from "@querydeck/types";
import type { Db } from "../db/client.js";
import { sha256Hex } from "../crypto/hash.js";
import { QueryDeckError } from "../errors.js";
import { DEFAULT_SQL_POLICY, DEFAULT_MONGO_POLICY } from "@querydeck/types";
import { createApprovalRequest } from "./approvals.js";

export type { AgentPublic } from "@querydeck/types";

export function hashToken(token: string): string {
  return sha256Hex(token);
}

function generateToken(): string {
  return `querydeck_${randomBytes(24).toString("base64url")}`;
}

function assertWorkspacesExist(db: Db, workspaceIds: string[]): void {
  for (const wid of workspaceIds) {
    const w = db.prepare(`SELECT id FROM workspaces WHERE id = ?`).get(wid);
    if (!w) throw new QueryDeckError(`workspace ${wid} not found`, "WORKSPACE_NOT_FOUND", 400);
  }
}

function insertDefaultPolicies(db: Db, agentId: string, workspaceIds: string[], skipExisting: boolean): void {
  for (const wid of workspaceIds) {
    if (skipExisting) {
      const existing = db
        .prepare(`SELECT policy_json FROM agent_policies WHERE agent_id = ? AND workspace_id = ?`)
        .get(agentId, wid);
      if (existing) continue;
    }
    const w = db.prepare(`SELECT engine FROM workspaces WHERE id = ?`).get(wid) as { engine: string } | undefined;
    if (!w) continue;
    const policy = w.engine === "postgres" ? DEFAULT_SQL_POLICY : DEFAULT_MONGO_POLICY;
    db.prepare(`INSERT OR REPLACE INTO agent_policies (agent_id, workspace_id, policy_json) VALUES (?, ?, ?)`).run(
      agentId,
      wid,
      JSON.stringify(policy),
    );
  }
}

function workspaceApprovalStatus(db: Db, workspaceId: string): "pending" | "approved" {
  const w = db.prepare(`SELECT environment FROM workspaces WHERE id = ?`).get(workspaceId) as
    { environment: string } | undefined;
  return w?.environment === "prod" ? "pending" : "approved";
}

export function createAgent(db: Db, name: string, workspaceIds: string[]): { agent: AgentPublic; token: string } {
  const id = name.replace(/[^a-zA-Z0-9_-]/g, "-").toLowerCase();
  if (!id) throw new QueryDeckError("invalid agent name", "INVALID_AGENT_NAME", 400);
  const existing = db.prepare(`SELECT id FROM agents WHERE id = ?`).get(id);
  if (existing) throw new QueryDeckError(`agent "${id}" already exists — choose a different name`, "AGENT_EXISTS", 409);
  assertWorkspacesExist(db, workspaceIds);
  const token = generateToken();
  db.exec("BEGIN");
  try {
    db.prepare(`INSERT INTO agents (id, name, token_hash, created_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)`).run(
      id,
      name,
      hashToken(token),
    );
    for (const wid of workspaceIds) {
      const status = workspaceApprovalStatus(db, wid);
      db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id, approval_status) VALUES (?, ?, ?)`).run(
        id,
        wid,
        status,
      );
      if (status === "pending") {
        createApprovalRequest(db, {
          kind: "bind",
          agentId: id,
          workspaceId: wid,
          payload: { workspaceId: wid },
          ttlSeconds: 86_400,
        });
      }
    }
    insertDefaultPolicies(db, id, workspaceIds, false);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return { agent: getAgentPublic(db, id)!, token };
}

function workspaceIdsOf(db: Db, agentId: string): string[] {
  return (
    db.prepare(`SELECT workspace_id FROM agent_workspaces WHERE agent_id = ?`).all(agentId) as {
      workspace_id: string;
    }[]
  ).map((r) => r.workspace_id);
}

function toPublicAgent(a: AgentRow, workspaceIds: string[]): AgentPublic {
  return { id: a.id, name: a.name, workspaceIds, created_at: a.created_at, revoked: !!a.revoked_at };
}

export function getAgentPublic(db: Db, id: string): AgentPublic | null {
  const a = db.prepare(`SELECT * FROM agents WHERE id = ?`).get(id) as AgentRow | undefined;
  return a ? toPublicAgent(a, workspaceIdsOf(db, id)) : null;
}

/** Workspaces an agent is bound to and approved for (id/name/engine only — never credentials). */
export function getAgentWorkspaces(db: Db, agentId: string): AgentWorkspace[] {
  return db
    .prepare(
      `SELECT w.id, w.name, w.engine FROM workspaces w
       JOIN agent_workspaces aw ON aw.workspace_id = w.id
       WHERE aw.agent_id = ? AND aw.approval_status = 'approved'
       ORDER BY w.created_at, w.id`,
    )
    .all(agentId) as unknown as AgentWorkspace[];
}

export function listAgents(db: Db): AgentPublic[] {
  const agents = db.prepare(`SELECT * FROM agents ORDER BY created_at DESC`).all() as unknown as AgentRow[];
  const bindings = db.prepare(`SELECT agent_id, workspace_id FROM agent_workspaces`).all() as {
    agent_id: string;
    workspace_id: string;
  }[];
  const byAgent = new Map<string, string[]>();
  for (const b of bindings) {
    const list = byAgent.get(b.agent_id) ?? [];
    list.push(b.workspace_id);
    byAgent.set(b.agent_id, list);
  }
  return agents.map((a) => toPublicAgent(a, byAgent.get(a.id) ?? []));
}

export function revokeAgent(db: Db, id: string): boolean {
  const r = db.prepare(`UPDATE agents SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND revoked_at IS NULL`).run(id);
  return r.changes > 0;
}

/**
 * Undo a revocation: the profile and its existing token work again.
 * Only the revocation flag is cleared — bindings and policies are untouched.
 */
export function reactivateAgent(db: Db, id: string): boolean {
  const r = db.prepare(`UPDATE agents SET revoked_at = NULL WHERE id = ? AND revoked_at IS NOT NULL`).run(id);
  return r.changes > 0;
}

/**
 * Remove an agent profile for good. The token stops working immediately.
 * Rows with an FK to agents (agent_workspaces, agent_policies) are cleaned
 * first — with foreign_keys=ON a bare DELETE would fail. Approval requests and
 * elevation grants are functional rows for a profile that no longer exists, so
 * they go too; the audit log (query_log) keeps its rows.
 */
export function deleteAgent(db: Db, id: string): boolean {
  db.exec("BEGIN");
  let changes = 0;
  try {
    db.prepare(`DELETE FROM policy_versions WHERE agent_id = ?`).run(id);
    db.prepare(`DELETE FROM agent_policies WHERE agent_id = ?`).run(id);
    db.prepare(`DELETE FROM agent_workspaces WHERE agent_id = ?`).run(id);
    db.prepare(`DELETE FROM elevation_grants WHERE agent_id = ?`).run(id);
    db.prepare(`DELETE FROM approval_requests WHERE agent_id = ?`).run(id);
    changes = Number(db.prepare(`DELETE FROM agents WHERE id = ?`).run(id).changes);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return changes > 0;
}

export function resolveAgent(db: Db, token: string | null | undefined): AgentPublic | null {
  if (!token) return null;
  const a = db.prepare(`SELECT * FROM agents WHERE token_hash = ?`).get(hashToken(token)) as AgentRow | undefined;
  if (!a || a.revoked_at) return null;
  return toPublicAgent(a, workspaceIdsOf(db, a.id));
}

export function setWorkspaceBinding(db: Db, agentId: string, workspaceIds: string[]): void {
  const agent = getAgentPublic(db, agentId);
  if (!agent) throw new QueryDeckError(`agent ${agentId} not found`, "AGENT_NOT_FOUND", 404);
  assertWorkspacesExist(db, workspaceIds);
  db.exec("BEGIN");
  try {
    db.prepare(`DELETE FROM agent_workspaces WHERE agent_id = ?`).run(agentId);
    for (const wid of workspaceIds) {
      const status = workspaceApprovalStatus(db, wid);
      db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id, approval_status) VALUES (?, ?, ?)`).run(
        agentId,
        wid,
        status,
      );
      if (status === "pending") {
        createApprovalRequest(db, {
          kind: "bind",
          agentId,
          workspaceId: wid,
          payload: { workspaceId: wid },
          ttlSeconds: 86_400,
        });
      }
    }
    // Keep existing policies for re-bound workspaces; default (read-only) for new ones.
    insertDefaultPolicies(db, agentId, workspaceIds, true);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
