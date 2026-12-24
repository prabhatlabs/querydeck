// Policy simulator for SQL (v2). Uses the SAME classify + policy + statement checks as
// execution, but never connects to the database or returns rows.
import {
  QueryDeckError,
  elevationCovers,
  evalSqlOperation,
  getActiveGrants,
  getAgentBinding,
  getSqlPolicy,
  grantCovers,
  envelopeAllows,
  sqlObjectAllowed,
} from "@querydeck/core";
import type { SimulationResult, SimulatedDecision, SqlPolicy } from "@querydeck/types";
import { classifySql, opOf } from "../parser/engine.js";
import { enforceSqlPolicy, hasExplicitSqlLimit } from "../parser/guard.js";
import { isSqlFullScan, isSqlIntrospection, sqlCrossesSchemas } from "../query/policy-checks.js";

type Grants = ReturnType<typeof getActiveGrants>;

export function simulateSql(policy: SqlPolicy, sql: string, grants: Grants = []): SimulationResult {
  let classified;
  try {
    classified = classifySql(sql);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      allowed: false,
      reason: message.startsWith("SQL could not be parsed:") ? message : `SQL could not be parsed: ${message}`,
      rule: "PARSE_ERROR",
      warnings: ["Unparseable SQL is always rejected (fail closed)."],
      decisions: [],
    };
  }
  const op = opOf(classified.types);
  const decisions: SimulatedDecision[] = [];
  const elevationWarnings: string[] = [];
  for (const scope of classified.scopes.length > 0 ? classified.scopes : [{ table: undefined, schema: undefined }]) {
    const ev = evalSqlOperation(policy, op, scope);
    const scopeArg = { schema: scope.schema, table: scope.table };
    // Allowed by an active grant AND still permitted by the policy envelope.
    const covered = !ev.allowed && grantCovers(grants, op, scopeArg) && envelopeAllows(policy.elevated, op, scopeArg);
    // The envelope permits it but no grant is live yet: the agent may self-serve one.
    const elevatable = !ev.allowed && !covered && envelopeAllows(policy.elevated, op, scopeArg);
    if (elevatable) {
      elevationWarnings.push(
        `${op} at ${scope.schema ? `${scope.schema}.${scope.table}` : (scope.table ?? "workspace")} is outside the base policy but inside the elevated envelope — the agent can request it (request_elevation).`,
      );
    }
    const opAllowed = ev.allowed || covered;
    const objectAllowed = !scope.schema && !scope.table ? true : sqlObjectAllowed(policy, scopeArg);
    decisions.push({
      operation: op,
      scope: scope.schema ? `${scope.schema}.${scope.table}` : (scope.table ?? "workspace"),
      allowed: opAllowed && objectAllowed,
      rule: !opAllowed ? (covered ? "grant" : ev.rule) : !objectAllowed ? "OBJECT_DENIED" : covered ? "grant" : ev.rule,
    });
  }
  const denied = decisions.find((d) => !d.allowed);
  if (denied) {
    return {
      allowed: false,
      reason: `${op} denied at ${denied.scope} by rule ${denied.rule}`,
      rule: denied.rule,
      warnings: elevationWarnings,
      decisions,
    };
  }
  try {
    enforceSqlPolicy(policy, classified, sql);
  } catch (err) {
    return {
      allowed: false,
      reason: err instanceof QueryDeckError ? err.message : String(err),
      rule: err instanceof QueryDeckError ? err.code : "STATEMENT_DENIED",
      warnings: elevationWarnings,
      decisions,
    };
  }
  const warnings: string[] = [...elevationWarnings];
  const deny = (reason: string, rule: string): SimulationResult => ({
    allowed: false,
    reason,
    rule,
    warnings,
    decisions,
  });
  const isReadSelect = classified.inspection.hasSelect && !classified.writes && !classified.isExplain;
  const rows = policy.controls.rows;
  const hasRowFilters = rows.mandatoryFilters.length + rows.defaultFilters.length > 0;
  const hasAgeCheck = rows.maxAgeDays != null && classified.scopes.length > 0;
  const ageBypassed =
    !hasAgeCheck ||
    classified.scopes.every((scope) =>
      elevationCovers(policy, grants, op, { schema: scope.schema, table: scope.table }),
    );
  const hasAgeWindow = hasAgeCheck && !ageBypassed;
  if (hasRowFilters && !isReadSelect) {
    return deny(
      "this policy requires row filters — use a structured read or a single SELECT without locking/DML",
      "ROW_FILTER_REQUIRED",
    );
  }
  if (hasAgeWindow && !isReadSelect) {
    return deny(
      `this policy enforces rows.maxAgeDays=${rows.maxAgeDays} — use a structured read or a single SELECT without locking/DML`,
      "MAX_AGE_UNENFORCEABLE",
    );
  }
  const autoLimit = policy.controls.results.autoInjectLimit;
  if (
    isReadSelect &&
    classified.scopes.length > 0 &&
    policy.controls.results.requirePagination &&
    !hasExplicitSqlLimit(classified) &&
    !autoLimit
  ) {
    return deny("this policy requires pagination — add a LIMIT clause to the query", "PAGINATION_REQUIRED");
  }
  const dangerousAllowed = (kind: "fullScan" | "crossCollection", scope: { schema?: string; table?: string }) =>
    policy.controls.dangerous[kind] || elevationCovers(policy, grants, kind, scope);
  const fullScan = isSqlFullScan(classified) && !hasRowFilters && !hasAgeWindow && !autoLimit;
  if (fullScan) {
    const targetScopes: Array<{ schema?: string; table?: string }> =
      classified.scopes.length > 0 ? classified.scopes : [{}];
    if (targetScopes.some((scope) => !dangerousAllowed("fullScan", { schema: scope.schema, table: scope.table }))) {
      return deny("fullScan is disabled for this agent (dangerous-read tier)", "DANGEROUS_READ_DENIED");
    }
  }
  if (sqlCrossesSchemas(classified)) {
    if (classified.scopes.some((scope) => !dangerousAllowed("crossCollection", { schema: scope.schema, table: scope.table }))) {
      return deny("crossCollection is disabled for this agent (dangerous-read tier)", "DANGEROUS_READ_DENIED");
    }
  }
  if (isSqlIntrospection(classified) && policy.controls.objects.systemDeny) {
    const scope = classified.scopes[0];
    if (!dangerousAllowed("fullScan", { schema: scope?.schema, table: scope?.table })) {
      return deny(
        "server introspection (SHOW / current_user / version / current_setting / file functions) is not allowed for agents",
        "INTROSPECTION_DENIED",
      );
    }
  }
  if (policy.controls.objects.viewOnly) {
    warnings.push("objects.viewOnly is verified against database relation metadata at runtime.");
  }
  if (hasAgeWindow) {
    warnings.push("rows.maxAgeDays requires a usable timestamp column at runtime (fails closed if none exists).");
  }
  if (classified.writes) warnings.push("This is a write statement; agents can only write via structured tools.");
  if (classified.explainAnalyze) warnings.push("EXPLAIN ANALYZE executes the query.");
  return { allowed: true, reason: "Allowed by the simulated policy.", rule: "allowed", warnings, decisions };
}

/** Human-facing helper: load policy + binding, then simulate. */
export function simulateSqlForAgent(
  db: Parameters<typeof getSqlPolicy>[0],
  agentId: string,
  workspaceId: string,
  sql: string,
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
  return simulateSql(getSqlPolicy(db, agentId, workspaceId), sql, getActiveGrants(db, agentId, workspaceId));
}
