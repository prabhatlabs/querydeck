// Policy simulator for SQL (v2). Uses the SAME classify + policy + statement checks as
// execution, but never connects to the database or returns rows.
import {
  QueryDeckError,
  evalSqlOperation,
  getActiveGrants,
  getAgentBinding,
  getSqlPolicy,
  grantCovers,
  envelopeAllows,
} from "@querydeck/core";
import type { SimulationResult, SimulatedDecision, SqlPolicy } from "@querydeck/types";
import { classifySql, opOf } from "../parser/engine.js";
import { enforceSqlPolicy } from "../parser/guard.js";

type Grants = ReturnType<typeof getActiveGrants>;

export function simulateSql(policy: SqlPolicy, sql: string, grants: Grants = []): SimulationResult {
  let classified;
  try {
    classified = classifySql(sql);
  } catch (err) {
    return {
      allowed: false,
      reason: `SQL could not be parsed: ${err instanceof Error ? err.message : String(err)}`,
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
    decisions.push({
      operation: op,
      scope: scope.schema ? `${scope.schema}.${scope.table}` : (scope.table ?? "workspace"),
      allowed: ev.allowed || covered,
      rule: covered ? "grant" : ev.rule,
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
      warnings: [],
      decisions,
    };
  }
  const warnings: string[] = [...elevationWarnings];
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
