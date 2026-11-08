// SQL policy parser (spec §7.3). Real parser — not keyword checks.
import { parse } from "pgsql-ast-parser";

type AST = ReturnType<typeof parse>[number];

const WRITE = new Set(["insert", "update", "delete", "drop", "drop table", "truncate", "alter"]);

function normType(t: string): string {
  const l = t.toLowerCase().trim();
  if (l.startsWith("drop")) return "drop";
  return l;
}

export function typesOf(ast: AST[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (v: any) => {
    if (v && typeof v === "object") {
      if (typeof v.type === "string" && ["select", "insert", "update", "delete", "with", "drop table", "drop", "explain"].includes(v.type.toLowerCase())) {
        const n = normType(v.type);
        if (!seen.has(n)) { seen.add(n); out.push(n); }
      }
      Object.values(v).forEach(walk);
    }
  };
  ast.forEach(walk);
  return out;
}

export function hasWrite(ast: AST[]): boolean {
  const types = new Set<string>();
  const walk = (v: any) => {
    if (v && typeof v === "object") {
      if (typeof v.type === "string") types.add(normType(v.type));
      Object.values(v).forEach(walk);
    }
  };
  ast.forEach(walk);
  return [...types].some((t) => WRITE.has(t));
}

export function tablesOf(ast: AST[]): string[] {
  const tables = new Set<string>();
  const getName = (n: any): string | null => {
    if (typeof n === "string") return n;
    if (n && typeof n === "object" && typeof n.name === "string") return n.name;
    return null;
  };
  const walk = (v: any) => {
    if (v && typeof v === "object") {
      if (v.type === "table") { const n = getName(v.name); if (n) tables.add(n); }
      if (v.into?.name) { const n = getName(v.into.name ?? v.into); if (n) tables.add(n); }
      if (v.type === "insert" && v.into) { const n = getName(v.into.name ?? v.into); if (n) tables.add(n); }
      if (Array.isArray(v.names)) v.names.forEach((e: any) => { const n = getName(e.name ?? e); if (n) tables.add(n); });
      Object.values(v).forEach(walk);
    }
  };
  ast.forEach(walk);
  return [...tables];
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
  return { types, writes: hasWrite(ast), tables: tablesOf(ast), isExplain, explainAnalyze, ast };
}
