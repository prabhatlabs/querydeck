// Shared server-side policy gate (spec §4.2 step 4, §4.3). BOTH the REST controllers
// and the MCP tools call the same engine services, and every service runs this gate —
// human/agent parity is structural, not a convention. Agents: resolve profile →
// workspace binding → rate limit → policy evaluation (default deny) →
// elevated-access envelope (for denied ops only) → object allow/deny → effective limits.
// Humans (the authenticated local user) get the global limits.
//
// The gate THROWS QueryDeckError(blocked) but does not log: services wrap operations in
// withQueryLog, which records the block exactly once with the operation label.
import type {
  Actor,
  AgentPolicy,
  EffectiveLimits,
  SqlOperation,
  MongoOperation,
  SqlPolicy,
  MongoPolicy,
} from "@querydeck/types";
import type { Db } from "../db/client.js";
import { QueryDeckError } from "../errors.js";
import { effectiveConcurrency, effectiveLimits, effectiveRate } from "../limits/service.js";
import { getAgentPublic } from "./identity.js";
import { checkRateLimit } from "./rate-limit.js";
import {
  getSqlPolicy,
  getMongoPolicy,
  evalSqlOperation,
  evalMongoOperation,
  sqlObjectAllowed,
  mongoObjectAllowed,
} from "./policy.js";
import { envelopeAllows, getActiveGrants, grantCovers, type ElevationGrant, type GrantScope } from "./grants.js";
import { markElevated } from "../db/audit-context.js";

/** The single local human user (session-authenticated). Never derived from client input. */
export const HUMAN_ACTOR: Actor = { type: "human", id: "local" };

export interface SqlCheck {
  op: SqlOperation;
  schema?: string;
  table?: string;
  /**
   * Metadata-listing check (list schemas/tables): binding, approval and rate
   * limits still apply, but the workspace/scope operation and object checks are
   * skipped — visibility is decided per-row by the explorer's filters instead.
   * Without this, a deny-by-default agent with table scopes would be denied the
   * listing outright instead of seeing only its permitted tables.
   */
  listing?: boolean;
}

export interface MongoCheck {
  op: MongoOperation;
  db?: string;
  collection?: string;
  /** See `SqlCheck.listing`. */
  listing?: boolean;
}

export interface ResolvedGuard<P extends AgentPolicy> {
  limits: EffectiveLimits;
  policy: P;
  grants: ElevationGrant[];
  /** True when an active grant authorised a call the base policy denied. */
  elevated: boolean;
  concurrency: number;
}

export interface AgentBinding {
  workspace_id: string;
  target: "primary" | "replica";
}

export function getAgentBinding(db: Db, agentId: string, workspaceId: string): AgentBinding | null {
  const row = db
    .prepare(`SELECT workspace_id, target FROM agent_workspaces WHERE agent_id = ? AND workspace_id = ?`)
    .get(agentId, workspaceId) as AgentBinding | undefined;
  return row ?? null;
}

/** Which connection an operation should use. Humans always use the primary. */
export function bindingTargetFor(db: Db, actor: Actor, workspaceId: string): "primary" | "replica" {
  if (actor.type !== "agent") return "primary";
  return getAgentBinding(db, actor.id, workspaceId)?.target ?? "primary";
}

function agentContext(db: Db, actor: Actor, workspaceId: string): void {
  const agent = getAgentPublic(db, actor.id);
  if (!agent || agent.revoked) {
    throw QueryDeckError.blocked("agent not found or revoked", "AGENT_REVOKED", 401);
  }
  const binding = getAgentBinding(db, actor.id, workspaceId);
  if (!binding) {
    throw QueryDeckError.blocked(
      `agent ${actor.id} is not bound to workspace ${workspaceId}`,
      "WORKSPACE_NOT_BOUND",
      403,
    );
  }
}

function rateLimit(actor: Actor, policy: AgentPolicy, ops: string[]): void {
  const rate = policy.controls.rate;
  const unique = [...new Set(ops)];
  for (const op of unique) {
    const perOp = rate.perOperation[op];
    const limit = effectiveRate(perOp !== undefined ? Math.min(perOp, rate.perMinute) : rate.perMinute);
    if (!checkRateLimit(actor.id, limit, op)) {
      throw QueryDeckError.blocked(
        `rate limit exceeded for ${op} (${limit}/minute) — retry shortly`,
        "RATE_LIMITED",
        429,
      );
    }
  }
}

function deny(message: string, code: string): never {
  throw QueryDeckError.blocked(message, code, 403);
}

/** Object allow/deny, system catalogs and view-only intent. Empty allowlist = allow all. */
function assertSqlObject(policy: SqlPolicy, scope?: { schema?: string; table?: string }): void {
  if (!scope?.schema && !scope?.table) return;
  if (!sqlObjectAllowed(policy, scope)) {
    deny(
      `object "${scope.schema ? `${scope.schema}.` : ""}${scope.table ?? scope.schema}" is not allowed by policy`,
      "OBJECT_DENIED",
    );
  }
}

function assertMongoObject(policy: MongoPolicy, scope?: { db?: string; collection?: string }): void {
  if (!scope?.db && !scope?.collection) return;
  if (!mongoObjectAllowed(policy, scope)) {
    deny(
      `object "${scope.db ? `${scope.db}.` : ""}${scope.collection ?? scope.db}" is not allowed by policy`,
      "OBJECT_DENIED",
    );
  }
}

/** Evaluate every referenced scope; ANY denial denies the whole operation. Grants may add the op. */
export function resolveSqlGuard(
  db: Db,
  actor: Actor,
  workspaceId: string,
  checks: SqlCheck[],
): ResolvedGuard<SqlPolicy> {
  if (actor.type !== "agent") {
    const policy = getSqlPolicy(db, "local", workspaceId);
    return {
      limits: effectiveLimits(),
      policy,
      grants: [],
      elevated: false,
      concurrency: effectiveConcurrency(),
    };
  }
  agentContext(db, actor, workspaceId);
  const policy = getSqlPolicy(db, actor.id, workspaceId);
  rateLimit(
    actor,
    policy,
    checks.map((c) => c.op),
  );
  const grants = getActiveGrants(db, actor.id, workspaceId);
  let elevated = false;
  for (const check of checks) {
    if (check.listing) continue;
    const scope = { schema: check.schema, table: check.table };
    const ev = evalSqlOperation(policy, check.op, scope);
    if (!ev.allowed) {
      // Elevated access: an active grant covers the op AND the policy envelope still
      // allows it (re-checked here, so tightening the policy revokes live grants).
      if (!grantCovers(grants, check.op, scope) || !envelopeAllows(policy.elevated, check.op, scope)) {
        throw QueryDeckError.blocked(`${check.op} denied by agent policy (${ev.rule})`, "POLICY_DENIED", 403);
      }
      elevated = true;
    }
    // Object allow/deny rules always apply — elevation relaxes the operation matrix only.
    assertSqlObject(policy, scope);
  }
  if (elevated) markElevated();
  return {
    limits: effectiveLimits(policy.limits),
    policy,
    grants,
    elevated,
    concurrency: effectiveConcurrency(policy.controls.rate.concurrent),
  };
}

export function resolveMongoGuard(
  db: Db,
  actor: Actor,
  workspaceId: string,
  checks: MongoCheck[],
): ResolvedGuard<MongoPolicy> {
  if (actor.type !== "agent") {
    const policy = getMongoPolicy(db, "local", workspaceId);
    return {
      limits: effectiveLimits(),
      policy,
      grants: [],
      elevated: false,
      concurrency: effectiveConcurrency(),
    };
  }
  agentContext(db, actor, workspaceId);
  const policy = getMongoPolicy(db, actor.id, workspaceId);
  rateLimit(
    actor,
    policy,
    checks.map((c) => c.op),
  );
  const grants = getActiveGrants(db, actor.id, workspaceId);
  let elevated = false;
  for (const check of checks) {
    if (check.listing) continue;
    const scope = { db: check.db, collection: check.collection };
    const ev = evalMongoOperation(policy, check.op, scope);
    if (!ev.allowed) {
      if (!grantCovers(grants, check.op, scope) || !envelopeAllows(policy.elevated, check.op, scope)) {
        throw QueryDeckError.blocked(`${check.op} denied by agent policy (${ev.rule})`, "POLICY_DENIED", 403);
      }
      elevated = true;
    }
    assertMongoObject(policy, scope);
  }
  if (elevated) markElevated();
  return {
    limits: effectiveLimits(policy.limits),
    policy,
    grants,
    elevated,
    concurrency: effectiveConcurrency(policy.controls.rate.concurrent),
  };
}

/** Compatibility wrappers: most services only need the effective limits. */
export function guardSql(db: Db, actor: Actor, workspaceId: string, checks: SqlCheck[]): EffectiveLimits {
  return resolveSqlGuard(db, actor, workspaceId, checks).limits;
}

export function guardMongo(db: Db, actor: Actor, workspaceId: string, checks: MongoCheck[]): EffectiveLimits {
  return resolveMongoGuard(db, actor, workspaceId, checks).limits;
}

/**
 * Dangerous-read tier gate (export / full scan / cross-collection). Humans are
 * exempt. Enforcement is scope-aware: an elevated dangerous tier must be covered
 * by both a live grant and the policy envelope for the target object.
 */
export function assertDangerousAllowed(
  db: Db,
  actor: Actor,
  workspaceId: string,
  engine: "postgres" | "mongodb",
  kind: "export" | "fullScan" | "crossCollection",
  scope?: GrantScope,
): void {
  if (actor.type !== "agent") return;
  const policy =
    engine === "postgres" ? getSqlPolicy(db, actor.id, workspaceId) : getMongoPolicy(db, actor.id, workspaceId);
  if (policy.controls.dangerous[kind]) return;
  const granted = getActiveGrants(db, actor.id, workspaceId);
  // The envelope is the gate: a grant only counts if the policy still allows this tier.
  if (grantCovers(granted, kind, scope) && envelopeAllows(policy.elevated, kind, scope)) {
    markElevated();
    return;
  }
  deny(`${kind} is disabled for this agent (dangerous-read tier)`, "DANGEROUS_READ_DENIED");
}

/** True when an active grant + the current policy envelope cover this op+scope. */
export function elevationCovers(
  policy: AgentPolicy,
  grants: ElevationGrant[],
  op: string,
  scope?: GrantScope,
): boolean {
  return grantCovers(grants, op, scope) && envelopeAllows(policy.elevated, op, scope);
}

/**
 * rows.maxAgeDays applies unless the operation is performed under a valid
 * elevation grant covering it (or the caller already used a grant).
 */
export function canBypassAgeWindow(
  guard: ResolvedGuard<AgentPolicy>,
  op: string,
  scope?: GrantScope,
): boolean {
  if (guard.policy.controls.rows.maxAgeDays == null) return true;
  if (guard.elevated) return true;
  if (elevationCovers(guard.policy, guard.grants, op, scope)) {
    markElevated();
    return true;
  }
  return false;
}

/** True when the agent's policy/active grants allow the given dangerous tier (for soft checks). */
export function dangerousAllowed(
  db: Db,
  actor: Actor,
  workspaceId: string,
  engine: "postgres" | "mongodb",
  kind: "export" | "fullScan" | "crossCollection",
  scope?: GrantScope,
): boolean {
  if (actor.type !== "agent") return true;
  const policy =
    engine === "postgres" ? getSqlPolicy(db, actor.id, workspaceId) : getMongoPolicy(db, actor.id, workspaceId);
  if (policy.controls.dangerous[kind]) return true;
  const granted = getActiveGrants(db, actor.id, workspaceId);
  return grantCovers(granted, kind, scope) && envelopeAllows(policy.elevated, kind, scope);
}
