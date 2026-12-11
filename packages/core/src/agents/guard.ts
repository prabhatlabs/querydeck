// Shared server-side policy gate (spec §4.2 step 4, §4.3). BOTH the REST controllers
// and the MCP tools call the same engine services, and every service runs this gate —
// human/agent parity is structural, not a convention. Agents: resolve profile →
// workspace binding (+approval) → rate limit → policy evaluation (default deny) →
// active elevation grants (for denied ops only) → object allow/deny → effective limits.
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
import {
  getActiveGrants,
  grantCovers,
  hasWriteConfirmation,
  consumeApproval,
  type ElevationGrant,
} from "./approvals.js";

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
  approval_status: "pending" | "approved" | "denied";
}

export function getAgentBinding(db: Db, agentId: string, workspaceId: string): AgentBinding | null {
  const row = db
    .prepare(
      `SELECT workspace_id, target, approval_status FROM agent_workspaces WHERE agent_id = ? AND workspace_id = ?`,
    )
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
  if (binding.approval_status !== "approved") {
    throw QueryDeckError.blocked(
      `workspace binding is ${binding.approval_status} — a human must approve it in QueryDeck`,
      "APPROVAL_PENDING",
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
    const ev = evalSqlOperation(policy, check.op, { schema: check.schema, table: check.table });
    if (!ev.allowed) {
      if (grantCovers(grants, check.op, { schema: check.schema, table: check.table })) {
        elevated = true;
        continue;
      }
      throw QueryDeckError.blocked(`${check.op} denied by agent policy (${ev.rule})`, "POLICY_DENIED", 403);
    }
    assertSqlObject(policy, { schema: check.schema, table: check.table });
  }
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
    const ev = evalMongoOperation(policy, check.op, { db: check.db, collection: check.collection });
    if (!ev.allowed) {
      if (grantCovers(grants, check.op, { db: check.db, collection: check.collection })) {
        elevated = true;
        continue;
      }
      throw QueryDeckError.blocked(`${check.op} denied by agent policy (${ev.rule})`, "POLICY_DENIED", 403);
    }
    assertMongoObject(policy, { db: check.db, collection: check.collection });
  }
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

/** Dangerous-read tier gate (export / full scan / cross-collection). Humans are exempt. */
export function assertDangerousAllowed(
  db: Db,
  actor: Actor,
  workspaceId: string,
  engine: "postgres" | "mongodb",
  kind: "export" | "fullScan" | "crossCollection",
): void {
  if (actor.type !== "agent") return;
  const policy =
    engine === "postgres" ? getSqlPolicy(db, actor.id, workspaceId) : getMongoPolicy(db, actor.id, workspaceId);
  const granted = getActiveGrants(db, actor.id, workspaceId);
  if (policy.controls.dangerous[kind]) return;
  if (grantCovers(granted, kind)) return;
  deny(`${kind} is disabled for this agent (dangerous-read tier)`, "DANGEROUS_READ_DENIED");
}

/** Write confirmation (soft mode). No-op for humans or when policy does not require it. */
export function assertWriteConfirmed(
  db: Db,
  actor: Actor,
  workspaceId: string,
  policy: AgentPolicy,
  payload: unknown,
): void {
  if (actor.type !== "agent" || !policy.controls.requireConfirm) return;
  const request = hasWriteConfirmation(db, actor.id, workspaceId, payload);
  if (!request) {
    throw QueryDeckError.blocked(
      "this write requires human confirmation — request approval (request_write_confirm) and retry the identical write",
      "WRITE_CONFIRM_REQUIRED",
      409,
    );
  }
  consumeApproval(db, request.id);
}
