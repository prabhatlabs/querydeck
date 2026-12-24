// SQL classification (spec §7.3). Real parser — not keyword checks.
// FAIL-CLOSED ALLOWLIST: a statement is a read ONLY when its top-level type is a
// known read-only form. The old denylist missed real AST types ("truncate table",
// "alter table", "do", "set", "create function"), letting agents run TRUNCATE /
// ALTER / DO $$…DELETE…$$ / SET role through the read path. Unknown forms are
// writes; unparseable SQL throws (callers reject).
import { QueryDeckError } from "@querydeck/core";
import { parse } from "pgsql-ast-parser";
import { isSystemCatalogTable, type SqlOperation } from "@querydeck/types";

type AST = ReturnType<typeof parse>[number];
type Node = { type?: string; [key: string]: unknown };

const READ_ONLY = new Set(["select", "show", "values"]);

function normType(t: string): string {
  return t.toLowerCase().trim();
}

function isWithType(t: string | undefined): boolean {
  return t === "with" || t === "with recursive";
}

/** CTE bodies: regular WITH has a bind array; WITH RECURSIVE has a single bind statement. */
function withBindStatements(node: Node): unknown[] {
  if (Array.isArray(node.bind)) return node.bind.map((b) => (b as Node)?.statement);
  return node.bind ? [node.bind] : [];
}

function isReadOnlyStatement(stmt: unknown): boolean {
  const s = stmt as Node | null;
  if (!s || typeof s !== "object" || typeof s.type !== "string") return false;
  const t = normType(s.type);
  if (isWithType(t)) {
    // CTEs: every bound statement AND the main statement must be read-only.
    return withBindStatements(s).every((b) => isReadOnlyStatement(b)) && isReadOnlyStatement(s.in);
  }
  if (t === "union" || t === "union all") {
    return isReadOnlyStatement(s.left) && isReadOnlyStatement(s.right);
  }
  return READ_ONLY.has(t);
}

function parseSqlOrBlock(sql: string): AST[] {
  try {
    return parse(sql) as AST[];
  } catch (err) {
    throw QueryDeckError.blocked(
      `SQL could not be parsed: ${err instanceof Error ? err.message : String(err)}`,
      "PARSE_ERROR",
      400,
    );
  }
}

/** True when ANY statement is not provably read-only (allowlist inversion). */
function hasWrite(ast: AST[]): boolean {
  return ast.some((stmt) => !isReadOnlyStatement(stmt));
}

/** Statement types present (top-level + inside CTEs), normalized, first-seen order. */
function typesOf(ast: AST[]): string[] {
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
    if (isWithType(n)) {
      withBindStatements(s).forEach((b) => visit(b));
      visit(s.in);
      return;
    }
    if (n === "union" || n === "union all") {
      visit(s.left);
      visit(s.right);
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
  if (typeof v === "string") {
    // Unqualified catalog relations resolve to pg_catalog via search_path.
    return isSystemCatalogTable(v) ? { schema: "pg_catalog", table: v } : { table: v };
  }
  const n = v as Node | null;
  if (n && typeof n === "object" && typeof n.name === "string") {
    const schema = typeof n.schema === "string" ? n.schema : undefined;
    return { schema: schema ?? (isSystemCatalogTable(n.name) ? "pg_catalog" : undefined), table: n.name };
  }
  return null;
}

/** Schema-qualified tables referenced by the statements; CTE aliases excluded. */
function tablesOf(ast: AST[]): QualifiedTable[] {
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
    if (n.type === "with recursive") {
      const alias = n.alias as Node | undefined;
      if (typeof alias?.name === "string") cte.add(alias.name);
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

export interface SqlInspection {
  statementCount: number;
  selects: number;
  joins: number;
  joinTypes: string[];
  subqueries: number;
  cteDepth: number;
  recursiveCte: boolean;
  forUpdate: boolean;
  selectStar: boolean;
  hasSelect: boolean;
}

function normalizeJoinType(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.toUpperCase();
  if (t.includes("CROSS")) return "cross";
  if (t.includes("LEFT")) return "left";
  if (t.includes("RIGHT")) return "right";
  if (t.includes("FULL")) return "full";
  if (t.includes("INNER")) return "inner";
  return t.toLowerCase().replace(/\s+join$/, "");
}

function inspectAst(ast: AST[]): SqlInspection {
  let selects = 0;
  let joins = 0;
  let cteDepth = 0;
  let recursiveCte = false;
  let forUpdate = false;
  let selectStar = false;
  const joinTypes = new Set<string>();

  const walk = (v: unknown, depth = 0): void => {
    if (Array.isArray(v)) {
      v.forEach((x) => walk(x, depth));
      return;
    }
    const n = v as Node | null;
    if (!n || typeof n !== "object") return;
    if (n.type === "select") {
      selects += 1;
      if (n.for && typeof n.for === "object") forUpdate = true;
      if (Array.isArray(n.from)) {
        for (const item of n.from as Node[]) {
          const join = item?.join as Node | undefined;
          if (join) {
            joins += 1;
            const jt = normalizeJoinType(join.type);
            if (jt) joinTypes.add(jt);
          }
        }
      }
      if (Array.isArray(n.columns)) {
        for (const col of n.columns as Node[]) {
          const expr = col?.expr as Node | undefined;
          if (expr?.type === "ref" && expr.name === "*") selectStar = true;
        }
      }
    }
    if (isWithType(n.type)) {
      if (n.type === "with recursive") recursiveCte = true;
      cteDepth = Math.max(cteDepth, depth + 1);
      withBindStatements(n).forEach((b) => walk(b, depth + 1));
      walk(n.in, depth + 1);
      return;
    }
    Object.values(n).forEach((x) => walk(x, depth));
  };
  ast.forEach((s) => walk(s, 0));

  return {
    statementCount: ast.length,
    selects,
    joins,
    joinTypes: [...joinTypes],
    subqueries: Math.max(0, selects - Math.min(selects, ast.length)),
    cteDepth,
    recursiveCte,
    forUpdate,
    selectStar,
    hasSelect: selects > 0,
  };
}

export function inspectSql(rawSql: string): SqlInspection {
  let sql = rawSql.trim();
  const m = sql.match(/^explain\s+(analyze\s+)?/i);
  if (m) sql = sql.slice(m[0].length);
  return inspectAst(parseSqlOrBlock(sql));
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
  const ast = parseSqlOrBlock(sql);
  const types = typesOf(ast);
  if (isExplain && !types.includes("explain")) types.unshift("explain");
  const scopes = tablesOf(ast);
  return {
    types,
    writes: hasWrite(ast),
    tables: scopes.map(qualifiedName),
    scopes,
    isExplain,
    explainAnalyze,
    ast,
    inspection: inspectAst(ast),
  };
}
