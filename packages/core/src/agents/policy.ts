// Agent policy storage + evaluation (spec §9.2, docs/SECURITY.md).
// Default deny for unknown operations; MOST-SPECIFIC scope wins (table/collection >
// schema/db > workspace) regardless of array order.
//
// v2 note: policies carry a full, validated shape with safe defaults filled in by Zod,
// including shared controls (fields/rows/objects/results/rate/audit), engine-specific
// controls, and elevated-access settings. A corrupt row always falls back to the
// read-only default — never fail open.
import type { Db } from "../db/client.js";
import type {
  Actor,
  AgentPolicy,
  SqlPolicy,
  MongoPolicy,
  SqlOperation,
  MongoOperation,
  EffectivePermissions,
  PolicyPreset,
  PolicyEnvironment,
  PolicyPresetName,
} from "@querydeck/types";
import {
  DEFAULT_SQL_POLICY,
  DEFAULT_MONGO_POLICY,
  DEFAULT_SQL_CONTROLS,
  DEFAULT_MONGO_CONTROLS,
  DEFAULT_CONTROLS,
  isSqlPolicy,
  isSystemCatalogTable,
} from "@querydeck/types";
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

/** Engine-appropriate validated policy, or null when the workspace is unknown. */
export function getPolicyForEngine(
  db: Db,
  agentId: string,
  workspaceId: string,
  engine: "postgres" | "mongodb",
): AgentPolicy {
  return engine === "postgres" ? getSqlPolicy(db, agentId, workspaceId) : getMongoPolicy(db, agentId, workspaceId);
}

/**
 * Store a policy and snapshot it in policy_versions (diff/audit history).
 * Callers MUST validate with SqlPolicySchema/MongoPolicySchema first (controllers do).
 */
export function setPolicy(
  db: Db,
  agentId: string,
  workspaceId: string,
  policy: SqlPolicy | MongoPolicy,
  author = "local",
  note?: string,
): void {
  const json = JSON.stringify(policy);
  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO agent_policies (agent_id, workspace_id, policy_json, updated_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(agent_id, workspace_id) DO UPDATE SET policy_json = excluded.policy_json, updated_at = CURRENT_TIMESTAMP`,
    ).run(agentId, workspaceId, json);
    db.prepare(
      `INSERT INTO policy_versions (agent_id, workspace_id, policy_json, author, note) VALUES (?, ?, ?, ?, ?)`,
    ).run(agentId, workspaceId, json, author, note ?? null);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export interface PolicyVersion {
  id: number;
  agent_id: string;
  workspace_id: string;
  policy_json: string;
  author: string;
  note: string | null;
  created_at: string;
}

export function listPolicyVersions(db: Db, agentId: string, workspaceId: string, limit = 20): PolicyVersion[] {
  return db
    .prepare(
      `SELECT id, agent_id, workspace_id, policy_json, author, note, created_at
       FROM policy_versions WHERE agent_id = ? AND workspace_id = ?
       ORDER BY id DESC LIMIT ?`,
    )
    .all(agentId, workspaceId, Math.min(Math.max(1, limit), 100)) as unknown as PolicyVersion[];
}

/** Deep-merge a partial policy over the safe defaults for its engine. */
export function normalizePolicyInput(engine: "postgres" | "mongodb", input: unknown): unknown {
  const base = structuredClone(engine === "postgres" ? DEFAULT_SQL_POLICY : DEFAULT_MONGO_POLICY) as AgentPolicy;
  return deepMerge(base, input);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function deepMerge(base: unknown, patch: unknown): unknown {
  if (patch === undefined) return base;
  if (!isPlainObject(base) || !isPlainObject(patch)) return patch;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    out[key] = deepMerge(base[key], value);
  }
  return out;
}

/** Build a policy from a named preset, keeping the safe defaults for everything else. */
export function policyFromPreset(
  engine: "postgres" | "mongodb",
  preset: PolicyPresetName,
  environment: PolicyEnvironment = "dev",
): SqlPolicy | MongoPolicy {
  const base = structuredClone(engine === "postgres" ? DEFAULT_SQL_POLICY : DEFAULT_MONGO_POLICY) as
    SqlPolicy | MongoPolicy;
  base.preset = preset as PolicyPreset;
  base.environment = environment;
  if (preset === "support-lookup") {
    base.controls.rows.maxAgeDays = 90;
    base.controls.fields.mode = "partial";
  }
  if (preset === "ops-write") {
    if (isSqlPolicy(base)) {
      base.operations = { ...base.operations, read: true, insert: true, update: true, delete: false, ddl: false };
      base.sql = { ...base.sql, writes: { ...base.sql.writes, maxAffectedRows: 25 } };
    } else {
      base.operations = {
        ...base.operations,
        find: true,
        aggregate: false,
        insert: true,
        update: true,
        delete: false,
      };
      base.mongo = {
        ...base.mongo,
        writes: { ...base.mongo.writes, maxMatched: 25, maxModified: 25 },
      };
    }
    base.controls.requireConfirm = true;
  }
  if (preset === "prod-read") {
    base.environment = "prod";
    base.limits = { ...base.limits, maxRows: 500, maxPageSize: 100, timeoutMs: 15_000 };
    base.controls.rate.perMinute = 60;
    base.controls.dangerous.export = false;
    base.elevated.prodRequiresApproval = true;
  }
  return base;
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

/** Object allow/deny for listing/preview. Empty allowlist = allow all. */
export function sqlObjectAllowed(policy: SqlPolicy, scope?: { schema?: string; table?: string }): boolean {
  if (!scope?.schema && !scope?.table) return true;
  const o = policy.controls.objects;
  if (o.systemDeny && scope.schema && ["pg_catalog", "information_schema", "pg_toast"].includes(scope.schema))
    return false;
  // Unqualified catalog references (e.g. `FROM pg_tables`) resolve to pg_catalog
  // via search_path despite carrying no schema — deny them the same way.
  if (o.systemDeny && !scope.schema && scope.table && isSystemCatalogTable(scope.table)) return false;
  if (o.schemasAllow.length > 0 && !scope.schema) return false;
  if (scope.schema && o.schemasAllow.length > 0 && !o.schemasAllow.includes(scope.schema)) return false;
  if (scope.table) {
    if (o.tablesDeny.includes(scope.table)) return false;
    const qualified = scope.schema ? `${scope.schema}.${scope.table}` : scope.table;
    if (o.tablesAllow.length > 0 && !o.tablesAllow.includes(scope.table) && !o.tablesAllow.includes(qualified)) {
      return false;
    }
  }
  return true;
}

export function mongoObjectAllowed(policy: MongoPolicy, scope?: { db?: string; collection?: string }): boolean {
  if (!scope?.db && !scope?.collection) return true;
  const o = policy.controls.objects;
  if (o.systemDeny && scope.db && ["admin", "config", "local"].includes(scope.db)) return false;
  if (o.databasesAllow.length > 0 && scope.db && !o.databasesAllow.includes(scope.db)) return false;
  if (scope.collection) {
    if (o.systemCollectionsDeny && scope.collection.startsWith("system.")) return false;
    if (o.tablesDeny.includes(scope.collection)) return false;
    const qualified = scope.db ? `${scope.db}.${scope.collection}` : scope.collection;
    if (o.tablesAllow.length > 0 && !o.tablesAllow.includes(scope.collection) && !o.tablesAllow.includes(qualified)) {
      return false;
    }
  }
  return true;
}

function isApprovedBinding(db: Db, agentId: string, workspaceId: string): boolean {
  const row = db
    .prepare(`SELECT approval_status FROM agent_workspaces WHERE agent_id = ? AND workspace_id = ?`)
    .get(agentId, workspaceId) as { approval_status?: string } | undefined;
  return row?.approval_status === "approved";
}

/**
 * Non-throwing policy check for listing/filtering metadata. Humans are always allowed.
 * BOTH the operation scopes and the object allow/deny controls must permit the
 * scope — otherwise `tablesAllow`/`schemasAllow`/`systemDeny` would be enforced
 * on reads but leaked via listings (metadata leakage).
 */
export function isSqlOperationAllowed(
  db: Db,
  actor: Actor,
  workspaceId: string,
  op: SqlOperation,
  scope?: { schema?: string; table?: string },
): boolean {
  if (actor.type !== "agent") return true;
  if (!isApprovedBinding(db, actor.id, workspaceId)) return false;
  const policy = getSqlPolicy(db, actor.id, workspaceId);
  return evalSqlOperation(policy, op, scope).allowed && sqlObjectAllowed(policy, scope);
}

export function isMongoOperationAllowed(
  db: Db,
  actor: Actor,
  workspaceId: string,
  op: MongoOperation,
  scope?: { db?: string; collection?: string },
): boolean {
  if (actor.type !== "agent") return true;
  if (!isApprovedBinding(db, actor.id, workspaceId)) return false;
  const policy = getMongoPolicy(db, actor.id, workspaceId);
  return evalMongoOperation(policy, op, scope).allowed && mongoObjectAllowed(policy, scope);
}

/**
 * Listing visibility for a schema: the schema itself is readable, or it
 * contains at least one table the agent may read (deny-by-default policies
 * with table scopes). Pure policy check — callers supply the resolved policy.
 */
export function sqlSchemaListingAllowed(policy: SqlPolicy, schema: string): boolean {
  if (evalSqlOperation(policy, "read", { schema }).allowed && sqlObjectAllowed(policy, { schema })) return true;
  return (policy.scopes ?? []).some(
    (s) =>
      s.scope === "table" &&
      s.operations.read &&
      (s.schema === undefined || s.schema === schema) &&
      sqlObjectAllowed(policy, { schema, table: s.table }),
  );
}

/** Listing visibility for a database: see `sqlSchemaListingAllowed`. */
export function mongoDatabaseListingAllowed(policy: MongoPolicy, db: string): boolean {
  if (evalMongoOperation(policy, "find", { db }).allowed && mongoObjectAllowed(policy, { db })) return true;
  return (policy.scopes ?? []).some(
    (s) =>
      s.scope === "collection" &&
      s.operations.find &&
      (s.db === undefined || s.db === db) &&
      mongoObjectAllowed(policy, { db, collection: s.collection }),
  );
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
    const binding = db
      .prepare(`SELECT target, approval_status FROM agent_workspaces WHERE agent_id = ? AND workspace_id = ?`)
      .get(agentId, wid) as { target: "primary" | "replica"; approval_status: string } | undefined;
    return {
      workspace: w ?? null,
      policy,
      storedPolicy,
      binding: binding ?? { target: "primary", approval_status: "approved" },
    };
  });
  return { agent, workspaces };
}

/** Preserve the DEFAULT_CONTROLS / engine controls exports for consumers that build policies. */
export { DEFAULT_CONTROLS, DEFAULT_SQL_CONTROLS, DEFAULT_MONGO_CONTROLS };
