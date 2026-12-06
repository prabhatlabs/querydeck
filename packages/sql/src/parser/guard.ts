// SQL statement-policy enforcement (v2). Fail-closed: anything the policy does not
// explicitly permit is refused before execution. The parser supplies structure, so this
// is not a keyword check.
import { QueryDeckError } from "@querydeck/core";
import type { SqlPolicy } from "@querydeck/types";
import type { classifySql } from "./engine.js";

type Classified = ReturnType<typeof classifySql>;

function deny(message: string, code: string): never {
  throw QueryDeckError.blocked(message, code, 403);
}

export function isDdlAllowed(policy: SqlPolicy, rawSql: string): boolean {
  const allow = policy.sql.ddlAllow ?? [];
  if (allow.length === 0) return false;
  const normalized = rawSql.trim().replace(/\s+/g, " ").toUpperCase();
  return allow.some((entry) => normalized.startsWith(entry.trim().replace(/\s+/g, " ").toUpperCase()));
}

/** Enforce v2 statement controls. Call only for agent actors. */
export function enforceSqlPolicy(policy: SqlPolicy, c: Classified, rawSql: string): void {
  const s = policy.sql.statements;
  const i = c.inspection;

  if (i.statementCount > 1 && !s.multi) {
    deny("multi-statement SQL is not allowed by this policy", "MULTI_STATEMENT_BLOCKED");
  }
  if (i.joins > s.maxJoins) {
    deny(`query has ${i.joins} joins; policy allows ${s.maxJoins}`, "JOIN_LIMIT_EXCEEDED");
  }
  for (const jt of i.joinTypes) {
    if (!s.joinTypes.includes(jt as never)) {
      deny(`join type "${jt}" is not allowed by this policy`, "JOIN_TYPE_DENIED");
    }
  }
  if (i.subqueries > s.maxSubqueries) {
    deny(`query has ${i.subqueries} subqueries; policy allows ${s.maxSubqueries}`, "SUBQUERY_LIMIT_EXCEEDED");
  }
  if (i.cteDepth > s.maxCteDepth) {
    deny(`CTE nesting depth ${i.cteDepth} exceeds policy limit ${s.maxCteDepth}`, "CTE_DEPTH_EXCEEDED");
  }
  if (i.forUpdate && !s.forUpdate) {
    deny("locking clauses (FOR UPDATE/SHARE) are not allowed by this policy", "LOCK_CLAUSE_DENIED");
  }
  if (c.explainAnalyze && !s.explainAnalyze) {
    deny("EXPLAIN ANALYZE is not allowed by this policy", "EXPLAIN_ANALYZE_DENIED");
  }
  if (i.selectStar && policy.controls.fields.forbidSelectStar) {
    deny("SELECT * is not allowed by this policy — list columns explicitly", "SELECT_STAR_DENIED");
  }
  // DDL statements are only allowed when they match the allowlist (and the caller has
  // already passed the operation check). Raw writes for agents are refused upstream.
  if (c.writes && !c.isExplain) {
    const ddlLike = c.types.some((t) =>
      /^(create|alter|drop|truncate|grant|revoke|comment|vacuum|analyze|reindex|cluster|copy|call|do|set|listen|notify|refresh)/.test(
        t,
      ),
    );
    if (ddlLike && !isDdlAllowed(policy, rawSql)) {
      deny("this DDL statement is not in the policy allowlist", "DDL_DENIED");
    }
  }
}

/** Wrap a read-only statement in a hard row cap (safe only for a single SELECT/VALUES). */
export function injectLimit(sql: string, maxRows: number): string {
  const trimmed = sql.trim().replace(/;+\s*$/, "");
  const cap = Math.max(1, Math.floor(maxRows));
  return `SELECT * FROM (${trimmed}) AS _qd_capped LIMIT ${cap}`;
}

/** Inject policy row predicates (trusted human-authored SQL fragments). */
export function injectRowFilters(sql: string, filters: string[], maxRows: number): string {
  const trimmed = sql.trim().replace(/;+\s*$/, "");
  const where = filters.map((f) => `(${f})`).join(" AND ");
  const cap = Math.max(1, Math.floor(maxRows));
  return `SELECT * FROM (${trimmed}) AS _qd_rows WHERE ${where} LIMIT ${cap}`;
}
