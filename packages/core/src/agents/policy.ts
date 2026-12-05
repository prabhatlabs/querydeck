// Agent policy storage + evaluation (spec §9.2, docs/SECURITY.md).
// Default deny for unknown operations; MOST-SPECIFIC scope wins (table/collection >
// schema/db > workspace) regardless of array order — the old implementation was
// first-match-in-array-order, which contradicted the documented precedence.
import type { Db } from "../db/client.js";
import type { SqlPolicy, MongoPolicy, SqlOperation, MongoOperation, EffectivePermissions } from "@querydeck/types";
import { DEFAULT_SQL_POLICY, DEFAULT_MONGO_POLICY } from "@querydeck/types";
import { SqlPolicySchema, MongoPolicySchema } from "@querydeck/types/zod";
import { getAgentPublic } from "./identity.js";

export type { SqlPolicy, MongoPolicy } from "@querydeck/types";
export { DEFAULT_SQL_POLICY, DEFAULT_MONGO_POLICY } from "@querydeck/types";

export function getPolicy(db: Db, agentId: string, workspaceId: string): unknown {
  const row = db
    .prepare(`SELECT policy_json FROM agent_policies WHERE agent_id = ? AND workspace_id = ?`)
    .get(agentId, workspaceId) as { policy_json: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.policy_json);
  } catch {
    return null;
  }
}

/** Validated SQL policy; corrupt/legacy rows fall back to the read-only default (never fail open). */
export function getSqlPolicy(db: Db, agentId: string, workspaceId: string): SqlPolicy {
  const parsed = SqlPolicySchema.safeParse(getPolicy(db, agentId, workspaceId));
  if (parsed.success) return parsed.data;
  return DEFAULT_SQL_POLICY;
}

/** Validated Mongo policy; corrupt/legacy rows fall back to the read-only default. */
export function getMongoPolicy(db: Db, agentId: string, workspaceId: string): MongoPolicy {
  const parsed = MongoPolicySchema.safeParse(getPolicy(db, agentId, workspaceId));
  if (parsed.success) return parsed.data;
  return DEFAULT_MONGO_POLICY;
}

/** Store a policy. Callers MUST validate with SqlPolicySchema/MongoPolicySchema first (controllers do). */
export function setPolicy(db: Db, agentId: string, workspaceId: string, policy: SqlPolicy | MongoPolicy): void {
  db.prepare(`INSERT OR REPLACE INTO agent_policies (agent_id, workspace_id, policy_json) VALUES (?, ?, ?)`).run(
    agentId,
    workspaceId,
    JSON.stringify(policy),
  );
}

export function evalSqlOperation(
  policy: SqlPolicy,
  op: SqlOperation,
  scope?: { schema?: string; table?: string },
): { allowed: boolean; rule: string } {
  const scopes = policy.scopes ?? [];
  if (scope?.table) {
    const candidates = scopes.filter(
      (s) => s.scope === "table" && s.table === scope.table && (s.schema === undefined || s.schema === scope.schema),
    );
    const rule = candidates.find((s) => s.schema === scope.schema) ?? candidates[0];
    if (rule)
      return { allowed: !!rule.operations[op], rule: `table:${scope.schema ? `${scope.schema}.` : ""}${scope.table}` };
  }
  if (scope?.schema) {
    const rule = scopes.find((s) => s.scope === "schema" && s.schema === scope.schema);
    if (rule) return { allowed: !!rule.operations[op], rule: `schema:${scope.schema}` };
  }
  return { allowed: !!policy.operations[op], rule: "workspace" };
}

export function evalMongoOperation(
  policy: MongoPolicy,
  op: MongoOperation,
  scope?: { db?: string; collection?: string },
): { allowed: boolean; rule: string } {
  const scopes = policy.scopes ?? [];
  if (scope?.collection) {
    const candidates = scopes.filter(
      (s) => s.scope === "collection" && s.collection === scope.collection && (s.db === undefined || s.db === scope.db),
    );
    const rule = candidates.find((s) => s.db === scope.db) ?? candidates[0];
    if (rule)
      return {
        allowed: !!rule.operations[op],
        rule: `collection:${scope.db ? `${scope.db}.` : ""}${scope.collection}`,
      };
  }
  if (scope?.db) {
    const rule = scopes.find((s) => s.scope === "db" && s.db === scope.db);
    if (rule) return { allowed: !!rule.operations[op], rule: `db:${scope.db}` };
  }
  return { allowed: !!policy.operations[op], rule: "workspace" };
}

export function getEffectivePermissions(db: Db, agentId: string): EffectivePermissions | null {
  const agent = getAgentPublic(db, agentId);
  if (!agent) return null;
  const workspaces = agent.workspaceIds.map((wid) => {
    const w = db.prepare(`SELECT id, name, engine FROM workspaces WHERE id = ?`).get(wid) as
      { id: string; name: string; engine: "postgres" | "mongodb" } | undefined;
    const policy =
      w?.engine === "postgres"
        ? getSqlPolicy(db, agentId, wid)
        : w?.engine === "mongodb"
          ? getMongoPolicy(db, agentId, wid)
          : null;
    return { workspace: w ?? null, policy };
  });
  return { agent, workspaces };
}
