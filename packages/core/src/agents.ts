// Agent identity + tokens + workspace binding + policy engine (spec §9.2, §9.4, §7.3, §8.4, Phase 3/4).
// Security: only token *hashes* stored; tokens shown once; revocation immediate; fail closed.
import { createHash, randomBytes } from "node:crypto";
import { openDb, logQuery, type Engine } from "./db.js";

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

export interface SqlPolicy {
  operations: { read: boolean; insert: boolean; update: boolean; delete: boolean; ddl: boolean };
  limits: { maxRows: number; maxBytes: number; timeoutMs: number };
  scopes?: Array<{ scope: "workspace" | "schema" | "table"; schema?: string; table?: string; operations: SqlPolicy["operations"] }>;
}

export interface MongoPolicy {
  operations: { find: boolean; aggregate: boolean; insert: boolean; update: boolean; delete: boolean };
  limits: { maxDocs: number; maxBytes: number; timeoutMs: number };
  scopes?: Array<{ scope: "workspace" | "db" | "collection"; db?: string; collection?: string; operations: MongoPolicy["operations"] }>;
}

export const DEFAULT_SQL_POLICY: SqlPolicy = {
  operations: { read: true, insert: false, update: false, delete: false, ddl: false },
  limits: { maxRows: 1000, maxBytes: 5_000_000, timeoutMs: 30_000 },
};

export const DEFAULT_MONGO_POLICY: MongoPolicy = {
  operations: { find: true, aggregate: true, insert: false, update: false, delete: false },
  limits: { maxDocs: 1000, maxBytes: 5_000_000, timeoutMs: 30_000 },
};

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
  // Seed default policies for each bound workspace.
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

export function getPolicy<T = any>(db: ReturnType<typeof openDb>, agentId: string, workspaceId: string): T | null {
  const row = db.prepare(`SELECT policy_json FROM agent_policies WHERE agent_id = ? AND workspace_id = ?`).get(agentId, workspaceId) as any;
  return row ? JSON.parse(row.policy_json) : null;
}

export function setPolicy(db: ReturnType<typeof openDb>, agentId: string, workspaceId: string, policy: unknown) {
  db.prepare(`INSERT OR REPLACE INTO agent_policies (agent_id, workspace_id, policy_json) VALUES (?, ?, ?)`).run(agentId, workspaceId, JSON.stringify(policy));
}

// --- Policy evaluation: default deny, most-specific scope wins (precedence documented in docs/SECURITY.md). ---
export function evalSqlOperation(policy: SqlPolicy, op: "read" | "insert" | "update" | "delete" | "ddl", scope?: { schema?: string; table?: string }): { allowed: boolean; rule: string } {
  // Check most-specific scopes first (table > schema > workspace).
  for (const s of policy.scopes ?? []) {
    if (s.scope === "table" && scope?.table === s.table) return { allowed: !!s.operations[op], rule: `table:${s.table}` };
    if (s.scope === "schema" && scope?.schema === s.schema) return { allowed: !!s.operations[op], rule: `schema:${s.schema}` };
  }
  return { allowed: !!policy.operations[op], rule: "workspace" };
}

export function evalMongoOperation(policy: MongoPolicy, op: "find" | "aggregate" | "insert" | "update" | "delete", scope?: { db?: string; collection?: string }): { allowed: boolean; rule: string } {
  for (const s of policy.scopes ?? []) {
    if (s.scope === "collection" && scope?.collection === s.collection) return { allowed: !!s.operations[op], rule: `collection:${s.collection}` };
    if (s.scope === "db" && scope?.db === s.db) return { allowed: !!s.operations[op], rule: `db:${s.db}` };
  }
  return { allowed: !!policy.operations[op], rule: "workspace" };
}

export function getEffectivePermissions(db: ReturnType<typeof openDb>, agentId: string) {
  const agent = getAgentPublic(db, agentId);
  if (!agent) return null;
  const workspaces = agent.workspaceIds.map((wid) => {
    const w = db.prepare(`SELECT id, name, engine FROM workspaces WHERE id = ?`).get(wid) as any;
    const policy = getPolicy(db, agentId, wid);
    return { workspace: w, policy };
  });
  return { agent, workspaces };
}

// --- Per-agent rate limiting (in-memory, Phase 5: persistent). ---
const rate = new Map<string, number[]>();
export function checkRateLimit(agentId: string, perMinute = 120): boolean {
  const now = Date.now();
  const hits = (rate.get(agentId) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= perMinute) return false;
  hits.push(now);
  rate.set(agentId, hits);
  return true;
}

export function logBlocked(db: ReturnType<typeof openDb>, agentId: string, workspaceId: string | null, operation: string, reason: string) {
  logQuery(db, { actor_type: "agent", actor_id: agentId, workspace_id: workspaceId, operation, policy_decision: "blocked", status: "blocked", summary: reason });
}
