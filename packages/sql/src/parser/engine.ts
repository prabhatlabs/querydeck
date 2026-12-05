// SQL classification (spec §7.3). Real parser — not keyword checks.
// FAIL-CLOSED ALLOWLIST: a statement is a read ONLY when its top-level type is a
// known read-only form. The old denylist missed real AST types ("truncate table",
// "alter table", "do", "set", "create function"), letting agents run TRUNCATE /
// ALTER / DO $$…DELETE…$$ / SET role through the read path. Unknown forms are
// writes; unparseable SQL throws (callers reject).
import { parse } from "pgsql-ast-parser";
import type { SqlOperation } from "@querydeck/types";

type AST = ReturnType<typeof parse>[number];
type Node = { type?: string; [key: string]: unknown };

const READ_ONLY = new Set(["select", "show", "values"]);

function normType(t: string): string {
  return t.toLowerCase().trim();
}

function isReadOnlyStatement(stmt: unknown): boolean {
  const s = stmt as Node | null;
  if (!s || typeof s !== "object" || typeof s.type !== "string") return false;
  const t = normType(s.type);
  if (t === "with") {
    // CTEs: every bound statement AND the main statement must be read-only.
    const bind = Array.isArray(s.bind) ? s.bind : [];
    return bind.every((b) => isReadOnlyStatement((b as Node)?.statement)) && isReadOnlyStatement(s.in);
  }
  return READ_ONLY.has(t);
}

/** True when ANY statement is not provably read-only (allowlist inversion). */
export function hasWrite(ast: AST[]): boolean {
  return ast.some((stmt) => !isReadOnlyStatement(stmt));
}

/** Statement types present (top-level + inside CTEs), normalized, first-seen order. */
export function typesOf(ast: AST[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (stmt: unknown): void => {
    const s = stmt as Node | null;
    if (!s || typeof s !== "object" || typeof s.type !== "string") return;
    const n = normType(s.type);
    if (!seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
    if (n === "with") {
      const bind = Array.isArray(s.bind) ? s.bind : [];
      bind.forEach((b) => visit((b as Node)?.statement));
      visit(s.in);
    }
  };
  ast.forEach(visit);
  return out;
}

// Maintenance/DDL/session-control forms map to the "ddl" policy operation.
const DDL_PREFIXES =
  /^(drop|create|alter|truncate|grant|revoke|comment|refresh|reindex|cluster|vacuum|analyze|security|do|set|copy|call|deallocate|prepare|execute|listen|notify|unlisten|begin|commit|rollback|abort|start|transaction|end|lock|discard|reset|close|fetch|move|declare|checkpoint|reassign|owned)/;

/** Most-restrictive operation for policy evaluation (ddl > delete > update > insert > read). */
export function opOf(types: string[]): SqlOperation {
  if (types.some((t) => DDL_PREFIXES.test(t))) return "ddl";
  if (types.includes("delete")) return "delete";
  if (types.includes("update")) return "update";
  if (types.includes("insert")) return "insert";
  return "read";
}

export interface QualifiedTable {
  schema?: string;
  table: string;
}

function refName(v: unknown): QualifiedTable | null {
  if (typeof v === "string") return { table: v };
  const n = v as Node | null;
  if (n && typeof n === "object" && typeof n.name === "string") {
    return { schema: typeof n.schema === "string" ? n.schema : undefined, table: n.name };
  }
  return null;
}

/** Schema-qualified tables referenced by the statements; CTE aliases excluded. */
export function tablesOf(ast: AST[]): QualifiedTable[] {
  // Pass 1: collect CTE aliases so they are not mistaken for real tables.
  const cte = new Set<string>();
  const walkCte = (v: unknown): void => {
    if (Array.isArray(v)) {
      v.forEach(walkCte);
      return;
    }
    const n = v as Node | null;
    if (!n || typeof n !== "object") return;
    if (n.type === "with" && Array.isArray(n.bind)) {
      for (const b of n.bind) {
        const alias = (b as Node)?.alias as Node | undefined;
        if (typeof alias?.name === "string") cte.add(alias.name);
      }
    }
    Object.values(n).forEach(walkCte);
  };
  ast.forEach(walkCte);

  // Pass 2: collect real table references (FROM/JOIN, INSERT into, UPDATE table,
  // DELETE from, TRUNCATE tables, DROP names).
  const out = new Map<string, QualifiedTable>();
  const add = (v: unknown): void => {
    const r = refName(v);
    if (!r || cte.has(r.table)) return;
    out.set(r.schema ? `${r.schema}.${r.table}` : r.table, r);
  };
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) {
      v.forEach(walk);
      return;
    }
    const n = v as Node | null;
    if (!n || typeof n !== "object") return;
    switch (n.type) {
      case "table":
        add(n.name);
        break;
      case "insert":
        add(n.into);
        break;
      case "update":
        add(n.table);
        break;
      case "delete":
        add(n.from);
        break;
      case "truncate table":
        if (Array.isArray(n.tables)) n.tables.forEach(add);
        break;
      case "drop table":
        if (Array.isArray(n.names)) n.names.forEach(add);
        break;
    }
    Object.values(n).forEach(walk);
  };
  ast.forEach(walk);
  return [...out.values()];
}

export function qualifiedName(t: QualifiedTable): string {
  return t.schema ? `${t.schema}.${t.table}` : t.table;
}

export function classifySql(rawSql: string) {
  let sql = rawSql.trim();
  // pgsql-ast-parser has no EXPLAIN support. Strip prefix and classify inner query;
  // warn callers about EXPLAIN ANALYZE executing the query (spec §7.1).
  let isExplain = false;
  let explainAnalyze = false;
  const m = sql.match(/^explain\s+(analyze\s+)?/i);
  if (m) {
    isExplain = true;
    explainAnalyze = !!m[1];
    sql = sql.slice(m[0].length);
  }
  const ast = parse(sql) as AST[];
  const types = typesOf(ast);
  if (isExplain && !types.includes("explain")) types.unshift("explain");
  const scopes = tablesOf(ast);
  return { types, writes: hasWrite(ast), tables: scopes.map(qualifiedName), scopes, isExplain, explainAnalyze, ast };
}
