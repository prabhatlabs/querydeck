import type { openDb } from "../db/client.js";
import { getAgentPublic } from "./identity.js";
import type { SqlPolicy, MongoPolicy } from "@dbhub/types";

export type { SqlPolicy, MongoPolicy } from "@dbhub/types";
export { DEFAULT_SQL_POLICY, DEFAULT_MONGO_POLICY } from "@dbhub/types";

export function getPolicy<T = any>(db: ReturnType<typeof openDb>, agentId: string, workspaceId: string): T | null {
  const row = db.prepare(`SELECT policy_json FROM agent_policies WHERE agent_id = ? AND workspace_id = ?`).get(agentId, workspaceId) as any;
  return row ? JSON.parse(row.policy_json) : null;
}

export function setPolicy(db: ReturnType<typeof openDb>, agentId: string, workspaceId: string, policy: unknown) {
  db.prepare(`INSERT OR REPLACE INTO agent_policies (agent_id, workspace_id, policy_json) VALUES (?, ?, ?)`).run(agentId, workspaceId, JSON.stringify(policy));
}

// Default deny, most-specific scope wins (docs/SECURITY.md).
export function evalSqlOperation(policy: SqlPolicy, op: "read" | "insert" | "update" | "delete" | "ddl", scope?: { schema?: string; table?: string }): { allowed: boolean; rule: string } {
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
