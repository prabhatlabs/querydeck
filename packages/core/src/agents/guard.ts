// Shared server-side policy gate (spec §4.2 step 4, §4.3). BOTH the REST controllers
// and the MCP tools call the same engine services, and every service runs this gate —
// human/agent parity is structural, not a convention. Agents: resolve profile →
// workspace binding → rate limit → policy evaluation (default deny) → effective limits.
// Humans (the authenticated local user) get the global limits.
//
// The gate THROWS QueryDeckError(blocked) but does not log: services wrap operations in
// withQueryLog, which records the block exactly once with the operation label.
import type { Actor, EffectiveLimits, SqlOperation, MongoOperation } from "@querydeck/types";
import type { Db } from "../db/client.js";
import { QueryDeckError } from "../errors.js";
import { LIMITS, effectiveLimits } from "../limits/service.js";
import { getAgentPublic } from "./identity.js";
import { checkRateLimit } from "./rate-limit.js";
import { getSqlPolicy, getMongoPolicy, evalSqlOperation, evalMongoOperation } from "./policy.js";

/** The single local human user (session-authenticated). Never derived from client input. */
export const HUMAN_ACTOR: Actor = { type: "human", id: "local" };

export interface SqlCheck {
  op: SqlOperation;
  schema?: string;
  table?: string;
}

export interface MongoCheck {
  op: MongoOperation;
  db?: string;
  collection?: string;
}

function agentContext(db: Db, actor: Actor, workspaceId: string) {
  const agent = getAgentPublic(db, actor.id);
  if (!agent || agent.revoked) {
    throw QueryDeckError.blocked("agent not found or revoked", "AGENT_REVOKED", 401);
  }
  if (!agent.workspaceIds.includes(workspaceId)) {
    throw QueryDeckError.blocked(
      `agent ${actor.id} is not bound to workspace ${workspaceId}`,
      "WORKSPACE_NOT_BOUND",
      403,
    );
  }
  if (!checkRateLimit(actor.id, LIMITS.RATE_LIMIT_PER_MIN)) {
    throw QueryDeckError.blocked(
      `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`,
      "RATE_LIMITED",
      429,
    );
  }
  return agent;
}

/** Evaluate every referenced scope; ANY denial denies the whole operation. */
export function guardSql(db: Db, actor: Actor, workspaceId: string, checks: SqlCheck[]): EffectiveLimits {
  if (actor.type !== "agent") return effectiveLimits();
  agentContext(db, actor, workspaceId);
  const policy = getSqlPolicy(db, actor.id, workspaceId);
  for (const check of checks) {
    const ev = evalSqlOperation(policy, check.op, { schema: check.schema, table: check.table });
    if (!ev.allowed) {
      throw QueryDeckError.blocked(`${check.op} denied by agent policy (${ev.rule})`, "POLICY_DENIED", 403);
    }
  }
  return effectiveLimits(policy.limits);
}

export function guardMongo(db: Db, actor: Actor, workspaceId: string, checks: MongoCheck[]): EffectiveLimits {
  if (actor.type !== "agent") return effectiveLimits();
  agentContext(db, actor, workspaceId);
  const policy = getMongoPolicy(db, actor.id, workspaceId);
  for (const check of checks) {
    const ev = evalMongoOperation(policy, check.op, { db: check.db, collection: check.collection });
    if (!ev.allowed) {
      throw QueryDeckError.blocked(`${check.op} denied by agent policy (${ev.rule})`, "POLICY_DENIED", 403);
    }
  }
  return effectiveLimits(policy.limits);
}
