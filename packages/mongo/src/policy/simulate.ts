// Policy simulator for Mongo (v2). Runs the same validator + policy evaluation as the
// live pipeline, without connecting to the database.
import {
  QueryDeckError,
  evalMongoOperation,
  getActiveGrants,
  getAgentBinding,
  getMongoPolicy,
  grantCovers,
  envelopeAllows,
} from "@querydeck/core";
import type { MongoPolicy, SimulationResult, SimulatedDecision } from "@querydeck/types";
import { validateFilter, validatePipeline, validateProjection, validateSort } from "../validation/pipeline.js";

type Grants = ReturnType<typeof getActiveGrants>;

export function simulateMongoFind(
  policy: MongoPolicy,
  db: string,
  collection: string,
  filter: Record<string, unknown>,
  projection?: Record<string, unknown>,
  sort?: Record<string, unknown>,
  grants: Grants = [],
): SimulationResult {
  const ev = evalMongoOperation(policy, "find", { db, collection });
  const scopeArg = { db, collection };
  const covered =
    !ev.allowed && grantCovers(grants, "find", scopeArg) && envelopeAllows(policy.elevated, "find", scopeArg);
  const elevatable = !ev.allowed && !covered && envelopeAllows(policy.elevated, "find", scopeArg);
  const warnings = elevatable
    ? [
        `find at ${db}.${collection} is outside the base policy but inside the elevated envelope — the agent can request it (request_elevation).`,
      ]
    : [];
  const decisions: SimulatedDecision[] = [
    {
      operation: "find",
      scope: `${db}.${collection}`,
      allowed: ev.allowed || covered,
      rule: covered ? "grant" : ev.rule,
    },
  ];
  if (!ev.allowed && !covered) {
    return { allowed: false, reason: `find denied by rule ${ev.rule}`, rule: ev.rule, warnings, decisions };
  }
  try {
    validateFilter(filter, policy, { requireNonEmpty: true });
    validateProjection(projection, policy);
    validateSort(sort, policy);
  } catch (err) {
    return {
      allowed: false,
      reason: err instanceof QueryDeckError ? err.message : String(err),
      rule: err instanceof QueryDeckError ? err.code : "FILTER_DENIED",
      warnings: [],
      decisions,
    };
  }
  return { allowed: true, reason: "Allowed by the simulated policy.", rule: "allowed", warnings, decisions };
}

export function simulateMongoAggregate(
  policy: MongoPolicy,
  db: string,
  collection: string,
  pipeline: Record<string, unknown>[],
  grants: Grants = [],
): SimulationResult {
  const ev = evalMongoOperation(policy, "aggregate", { db, collection });
  const scopeArg = { db, collection };
  const covered =
    !ev.allowed && grantCovers(grants, "aggregate", scopeArg) && envelopeAllows(policy.elevated, "aggregate", scopeArg);
  const elevatable = !ev.allowed && !covered && envelopeAllows(policy.elevated, "aggregate", scopeArg);
  const warnings = elevatable
    ? [
        `aggregate at ${db}.${collection} is outside the base policy but inside the elevated envelope — the agent can request it (request_elevation).`,
      ]
    : [];
  const decisions: SimulatedDecision[] = [
    {
      operation: "aggregate",
      scope: `${db}.${collection}`,
      allowed: ev.allowed || covered,
      rule: covered ? "grant" : ev.rule,
    },
  ];
  if (!ev.allowed && !covered) {
    return { allowed: false, reason: `aggregate denied by rule ${ev.rule}`, rule: ev.rule, warnings, decisions };
  }
  try {
    validatePipeline(pipeline, policy);
  } catch (err) {
    return {
      allowed: false,
      reason: err instanceof QueryDeckError ? err.message : String(err),
      rule: err instanceof QueryDeckError ? err.code : "PIPELINE_DENIED",
      warnings: [],
      decisions,
    };
  }
  return { allowed: true, reason: "Allowed by the simulated policy.", rule: "allowed", warnings, decisions };
}

export function simulateMongoForAgent(
  db: Parameters<typeof getMongoPolicy>[0],
  agentId: string,
  workspaceId: string,
  input:
    | {
        kind: "mongo-find";
        db: string;
        collection: string;
        filter?: Record<string, unknown>;
        projection?: Record<string, unknown>;
        sort?: Record<string, unknown>;
      }
    | { kind: "mongo-aggregate"; db: string; collection: string; pipeline: Record<string, unknown>[] },
): SimulationResult {
  const binding = getAgentBinding(db, agentId, workspaceId);
  if (!binding) {
    return {
      allowed: false,
      reason: "agent is not bound to this workspace",
      rule: "WORKSPACE_NOT_BOUND",
      warnings: [],
      decisions: [],
    };
  }
  const policy = getMongoPolicy(db, agentId, workspaceId);
  const grants = getActiveGrants(db, agentId, workspaceId);
  if (input.kind === "mongo-find") {
    return simulateMongoFind(
      policy,
      input.db,
      input.collection,
      input.filter ?? {},
      input.projection,
      input.sort,
      grants,
    );
  }
  return simulateMongoAggregate(policy, input.db, input.collection, input.pipeline, grants);
}
