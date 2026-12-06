// Agent policy storage + evaluation (spec §9.2, docs/SECURITY.md).
// Default deny for unknown operations; MOST-SPECIFIC scope wins (table/collection >
// schema/db > workspace) regardless of array order — the old implementation was
// first-match-in-array-order, which contradicted the documented precedence.
import type { Db } from "../db/client.js";
import type {
  Actor,
  AgentPolicy,
  SqlPolicy,
  MongoPolicy,
  SqlOperation,
  MongoOperation,
  EffectivePermissions,
} from "@querydeck/types";
import { DEFAULT_SQL_POLICY, DEFAULT_MONGO_POLICY } from "@querydeck/types";
import { SqlPolicySchema, MongoPolicySchema } from "@querydeck/types/zod";
import { getAgentPublic } from "./identity.js";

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

/** The workspace-level rule is the `scopes[]` workspace entry when present, else top-level ops. */
function sqlWorkspaceOperations(policy: SqlPolicy): SqlPolicy["operations"] {
  return (policy.scopes ?? []).find((s) => s.scope === "workspace")?.operations ?? policy.operations;
}

function mongoWorkspaceOperations(policy: MongoPolicy): MongoPolicy["operations"] {
  return (policy.scopes ?? []).find((s) => s.scope === "workspace")?.operations ?? policy.operations;
}

/**
 * Table-level SQL rules always apply to the table NAME, even when the query omits the
 * schema. A schema-qualified rule must not be bypassed by writing `FROM secrets`
 * instead of `FROM public.secrets`.
 *
 * - Qualified reference: exact (schema+table) rule wins, then the unqualified (table-only)
 *   rule; other schemas' rules do not apply.
 * - Unqualified reference: any matching table rule that DENIES the operation wins
 *   (fail closed), because the unqualified name could resolve to that schema.
 */
export function evalSqlOperation(
  policy: SqlPolicy,
  op: SqlOperation,
  scope?: { schema?: string; table?: string },
): { allowed: boolean; rule: string } {
  const scopes = policy.scopes ?? [];
  if (scope?.table) {
    const tableRules = scopes.filter((s) => s.scope === "table" && s.table === scope.table);
    if (scope.schema !== undefined) {
      const exact = tableRules.find((s) => s.schema === scope.schema);
      if (exact) return { allowed: !!exact.operations[op], rule: `table:${scope.schema}.${scope.table}` };
      const unqualified = tableRules.find((s) => s.schema === undefined);
      if (unqualified) return { allowed: !!unqualified.operations[op], rule: `table:${scope.table}` };
    } else if (tableRules.length > 0) {
      const denying = tableRules.find((s) => !s.operations[op]);
      if (denying) {
        return { allowed: false, rule: `table:${denying.schema ? `${denying.schema}.` : ""}${scope.table}` };
      }
      return { allowed: true, rule: `table:${scope.table}` };
    }
  }
  if (scope?.schema) {
    const rule = scopes.find((s) => s.scope === "schema" && s.schema === scope.schema);
    if (rule) return { allowed: !!rule.operations[op], rule: `schema:${scope.schema}` };
  }
  return { allowed: !!sqlWorkspaceOperations(policy)[op], rule: "workspace" };
}

/**
 * Mongo collection-level rules apply to the collection NAME. A db-qualified rule must
 * not be bypassed by omitting the database. Same fail-closed rule as SQL when the
 * database is unknown.
 */
export function evalMongoOperation(
  policy: MongoPolicy,
  op: MongoOperation,
  scope?: { db?: string; collection?: string },
): { allowed: boolean; rule: string } {
  const scopes = policy.scopes ?? [];
  if (scope?.collection) {
    const collectionRules = scopes.filter((s) => s.scope === "collection" && s.collection === scope.collection);
    if (scope.db !== undefined) {
      const exact = collectionRules.find((s) => s.db === scope.db);
      if (exact) {
        return { allowed: !!exact.operations[op], rule: `collection:${scope.db}.${scope.collection}` };
      }
      const unqualified = collectionRules.find((s) => s.db === undefined);
      if (unqualified) return { allowed: !!unqualified.operations[op], rule: `collection:${scope.collection}` };
    } else if (collectionRules.length > 0) {
      const denying = collectionRules.find((s) => !s.operations[op]);
      if (denying) {
        return {
          allowed: false,
          rule: `collection:${denying.db ? `${denying.db}.` : ""}${scope.collection}`,
        };
      }
      return { allowed: true, rule: `collection:${scope.collection}` };
    }
  }
  if (scope?.db) {
    const rule = scopes.find((s) => s.scope === "db" && s.db === scope.db);
    if (rule) return { allowed: !!rule.operations[op], rule: `db:${scope.db}` };
  }
  return { allowed: !!mongoWorkspaceOperations(policy)[op], rule: "workspace" };
}

/** Non-throwing policy check for listing/filtering metadata. Humans are always allowed. */
export function isSqlOperationAllowed(
  db: Db,
  actor: Actor,
  workspaceId: string,
  op: SqlOperation,
  scope?: { schema?: string; table?: string },
): boolean {
  if (actor.type !== "agent") return true;
  return evalSqlOperation(getSqlPolicy(db, actor.id, workspaceId), op, scope).allowed;
}

export function isMongoOperationAllowed(
  db: Db,
  actor: Actor,
  workspaceId: string,
  op: MongoOperation,
  scope?: { db?: string; collection?: string },
): boolean {
  if (actor.type !== "agent") return true;
  return evalMongoOperation(getMongoPolicy(db, actor.id, workspaceId), op, scope).allowed;
}

export function getEffectivePermissions(db: Db, agentId: string): EffectivePermissions | null {
  const agent = getAgentPublic(db, agentId);
  if (!agent) return null;
  const ids = agent.workspaceIds;
  const rows =
    ids.length > 0
      ? (db
          .prepare(`SELECT id, name, engine FROM workspaces WHERE id IN (${ids.map(() => "?").join(",")})`)
          .all(...ids) as { id: string; name: string; engine: "postgres" | "mongodb" }[])
      : [];
  const byId = new Map(rows.map((w) => [w.id, w]));
  const workspaces = ids.map((wid) => {
    const w = byId.get(wid);
    const policy =
      w?.engine === "postgres"
        ? getSqlPolicy(db, agentId, wid)
        : w?.engine === "mongodb"
          ? getMongoPolicy(db, agentId, wid)
          : null;
    // Raw row for the editor: null means "no explicit policy", which the effective
    // policy cannot express because it substitutes the read-only default.
    const storedPolicy = getPolicy(db, agentId, wid) as AgentPolicy | null;
    return { workspace: w ?? null, policy, storedPolicy };
  });
  return { agent, workspaces };
}
