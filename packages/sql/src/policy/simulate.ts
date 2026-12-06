// Policy simulator for SQL (v2). Uses the SAME classify + policy + statement checks as
// execution, but never connects to the database or returns rows.
import {
  QueryDeckError,
  evalSqlOperation,
  getActiveGrants,
  getAgentBinding,
  getSqlPolicy,
  grantCovers,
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
  for (const scope of classified.scopes.length > 0 ? classified.scopes : [{ table: undefined, schema: undefined }]) {
    const ev = evalSqlOperation(policy, op, scope);
    const covered = !ev.allowed && grantCovers(grants, op, { schema: scope.schema, table: scope.table });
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
      warnings: [],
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
  const warnings: string[] = [];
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
  if (!binding || binding.approval_status !== "approved") {
    return {
      allowed: false,
      reason: "agent is not bound to this workspace (or approval is pending)",
      rule: "WORKSPACE_NOT_BOUND",
      warnings: [],
      decisions: [],
    };
  }
  return simulateSql(getSqlPolicy(db, agentId, workspaceId), sql, getActiveGrants(db, agentId, workspaceId));
}
