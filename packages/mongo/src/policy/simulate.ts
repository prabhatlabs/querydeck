// Policy simulator for Mongo (v2). Runs the same validator + policy evaluation as the
// live pipeline, without connecting to the database.
import {
  QueryDeckError,
  elevationCovers,
  evalMongoOperation,
  getActiveGrants,
  getAgentBinding,
  getMongoPolicy,
  grantCovers,
  envelopeAllows,
  mongoObjectAllowed,
} from "@querydeck/core";
import type { MongoPolicy, SimulationResult, SimulatedDecision } from "@querydeck/types";
import {
  scanCrossCollectionTargets,
  validateFilter,
  validatePipeline,
  validateProjection,
  validateSort,
} from "../validation/pipeline.js";

type Grants = ReturnType<typeof getActiveGrants>;

function dangerousAllowed(
  policy: MongoPolicy,
  grants: Grants,
  kind: "fullScan" | "crossCollection",
  scope: { db: string; collection: string },
): boolean {
  return policy.controls.dangerous[kind] || elevationCovers(policy, grants, kind, scope);
}

function hasEffectivePolicyFilter(
  policy: MongoPolicy,
  grants: Grants,
  op: string,
  scope: { db: string; collection: string },
): boolean {
  if (
    policy.controls.rows.maxAgeDays != null &&
    !elevationCovers(policy, grants, op, scope)
  ) {
    return true;
  }
  return policy.controls.rows.mandatoryFilters.length + policy.controls.rows.defaultFilters.length > 0;
}

function aggregateIsFullScan(pipeline: Record<string, unknown>[]): boolean {
  let hasMatch = false;
  let hasLimit = false;
  for (const stage of pipeline) {
    if (!stage || typeof stage !== "object") continue;
    if ("$match" in stage) {
      const spec = stage.$match;
      if (spec && typeof spec === "object" && Object.keys(spec as object).length > 0) hasMatch = true;
    }
    if ("$limit" in stage) hasLimit = true;
  }
  return !hasMatch && !hasLimit;
}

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
  const opAllowed = ev.allowed || covered;
  const objectAllowed = mongoObjectAllowed(policy, scopeArg);
  const decisions: SimulatedDecision[] = [
    {
      operation: "find",
      scope: `${db}.${collection}`,
      allowed: opAllowed && objectAllowed,
      rule: !opAllowed ? (covered ? "grant" : ev.rule) : !objectAllowed ? "OBJECT_DENIED" : covered ? "grant" : ev.rule,
    },
  ];
  if (!opAllowed || !objectAllowed) {
    const denied = decisions[0]!;
    return { allowed: false, reason: `find denied by rule ${denied.rule}`, rule: denied.rule, warnings, decisions };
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
      warnings,
      decisions,
    };
  }
  const autoLimit = policy.controls.results.autoInjectLimit;
  if (policy.controls.results.requirePagination && !autoLimit) {
    return {
      allowed: false,
      reason: "this policy requires pagination — pass an explicit limit",
      rule: "PAGINATION_REQUIRED",
      warnings,
      decisions,
    };
  }
  const fullScan =
    Object.keys(filter).length === 0 &&
    !autoLimit &&
    !hasEffectivePolicyFilter(policy, grants, "find", scopeArg);
  if (fullScan && !dangerousAllowed(policy, grants, "fullScan", scopeArg)) {
    return {
      allowed: false,
      reason: "fullScan is disabled for this agent (dangerous-read tier)",
      rule: "DANGEROUS_READ_DENIED",
      warnings,
      decisions,
    };
  }
  if (policy.controls.objects.viewOnly) {
    warnings.push("objects.viewOnly is verified against database collection metadata at runtime.");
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
  const opAllowed = ev.allowed || covered;
  const objectAllowed = mongoObjectAllowed(policy, scopeArg);
  const decisions: SimulatedDecision[] = [
    {
      operation: "aggregate",
      scope: `${db}.${collection}`,
      allowed: opAllowed && objectAllowed,
      rule: !opAllowed ? (covered ? "grant" : ev.rule) : !objectAllowed ? "OBJECT_DENIED" : covered ? "grant" : ev.rule,
    },
  ];
  if (!opAllowed || !objectAllowed) {
    const denied = decisions[0]!;
    return { allowed: false, reason: `aggregate denied by rule ${denied.rule}`, rule: denied.rule, warnings, decisions };
  }
  try {
    validatePipeline(pipeline, policy);
  } catch (err) {
    return {
      allowed: false,
      reason: err instanceof QueryDeckError ? err.message : String(err),
      rule: err instanceof QueryDeckError ? err.code : "PIPELINE_DENIED",
      warnings,
      decisions,
    };
  }
  const autoLimit = policy.controls.results.autoInjectLimit;
  if (
    policy.controls.results.requirePagination &&
    !pipeline.some((stage) => typeof (stage as { $limit?: unknown }).$limit === "number") &&
    !autoLimit
  ) {
    return {
      allowed: false,
      reason: "this policy requires pagination — add an explicit $limit stage",
      rule: "PAGINATION_REQUIRED",
      warnings,
      decisions,
    };
  }
  const fullScan =
    aggregateIsFullScan(pipeline) &&
    !autoLimit &&
    !hasEffectivePolicyFilter(policy, grants, "aggregate", scopeArg);
  if (fullScan && !dangerousAllowed(policy, grants, "fullScan", scopeArg)) {
    return {
      allowed: false,
      reason: "fullScan is disabled for this agent (dangerous-read tier)",
      rule: "DANGEROUS_READ_DENIED",
      warnings,
      decisions,
    };
  }
  for (const target of scanCrossCollectionTargets(pipeline)) {
    if (!dangerousAllowed(policy, grants, "crossCollection", { db, collection: target })) {
      return {
        allowed: false,
        reason: "crossCollection is disabled for this agent (dangerous-read tier)",
        rule: "DANGEROUS_READ_DENIED",
        warnings,
        decisions,
      };
    }
  }
  if (policy.controls.objects.viewOnly) {
    warnings.push("objects.viewOnly is verified against database collection metadata at runtime.");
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
