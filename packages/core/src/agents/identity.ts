import { createHash, randomBytes } from "node:crypto";
import type { openDb } from "../db/client.js";
import { DEFAULT_SQL_POLICY, DEFAULT_MONGO_POLICY } from "./policy.js";

export interface Agent {
  id: string;
  name: string;
  token_hash: string;
  created_at: string;
  revoked_at: string | null;
}

export interface AgentPublic {
  id: string;
  name: string;
  workspaceIds: string[];
  created_at: string;
  revoked: boolean;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generateToken(): string {
  return `dbhub_${randomBytes(24).toString("base64url")}`;
}

export function createAgent(db: ReturnType<typeof openDb>, name: string, workspaceIds: string[]): { agent: AgentPublic; token: string } {
  const id = name.replace(/[^a-zA-Z0-9_-]/g, "-").toLowerCase();
  if (!id) throw new Error("invalid agent name");
  const token = generateToken();
  db.prepare(`INSERT OR REPLACE INTO agents (id, name, token_hash, created_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)`).run(id, name, hashToken(token));
  db.prepare(`DELETE FROM agent_workspaces WHERE agent_id = ?`).run(id);
  for (const wid of workspaceIds) {
    db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES (?, ?)`).run(id, wid);
  }
  for (const wid of workspaceIds) {
    const w = db.prepare(`SELECT engine FROM workspaces WHERE id = ?`).get(wid) as any;
    if (!w) continue;
    const policy = w.engine === "postgres" ? DEFAULT_SQL_POLICY : DEFAULT_MONGO_POLICY;
    db.prepare(`INSERT OR REPLACE INTO agent_policies (agent_id, workspace_id, policy_json) VALUES (?, ?, ?)`).run(id, wid, JSON.stringify(policy));
  }
  return { agent: getAgentPublic(db, id)!, token };
}

export function getAgentPublic(db: ReturnType<typeof openDb>, id: string): AgentPublic | null {
  const a = db.prepare(`SELECT * FROM agents WHERE id = ?`).get(id) as any;
  if (!a) return null;
  const ws = (db.prepare(`SELECT workspace_id FROM agent_workspaces WHERE agent_id = ?`).all(id) as any[]).map((r) => r.workspace_id);
  return { id: a.id, name: a.name, workspaceIds: ws, created_at: a.created_at, revoked: !!a.revoked_at };
}

export function listAgents(db: ReturnType<typeof openDb>): AgentPublic[] {
  return (db.prepare(`SELECT id FROM agents ORDER BY created_at DESC`).all() as any[]).map((r) => getAgentPublic(db, r.id)!);
}

export function revokeAgent(db: ReturnType<typeof openDb>, id: string): boolean {
  const r = db.prepare(`UPDATE agents SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND revoked_at IS NULL`).run(id);
  return r.changes > 0;
}

export function resolveAgent(db: ReturnType<typeof openDb>, token: string | null | undefined): AgentPublic | null {
  if (!token) return null;
  const a = db.prepare(`SELECT * FROM agents WHERE token_hash = ?`).get(hashToken(token)) as any;
  if (!a || a.revoked_at) return null;
  return getAgentPublic(db, a.id);
}

export function setWorkspaceBinding(db: ReturnType<typeof openDb>, agentId: string, workspaceIds: string[]) {
  db.prepare(`DELETE FROM agent_workspaces WHERE agent_id = ?`).run(agentId);
  for (const wid of workspaceIds) {
    db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES (?, ?)`).run(agentId, wid);
    const w = db.prepare(`SELECT engine FROM workspaces WHERE id = ?`).get(wid) as any;
    if (w) {
      const existing = db.prepare(`SELECT policy_json FROM agent_policies WHERE agent_id = ? AND workspace_id = ?`).get(agentId, wid) as any;
      if (!existing) {
        const policy = w.engine === "postgres" ? DEFAULT_SQL_POLICY : DEFAULT_MONGO_POLICY;
        db.prepare(`INSERT INTO agent_policies (agent_id, workspace_id, policy_json) VALUES (?, ?, ?)`).run(agentId, wid, JSON.stringify(policy));
      }
    }
  }
}
