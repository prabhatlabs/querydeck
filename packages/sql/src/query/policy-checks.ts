// Pure SQL policy predicates derived from the parsed AST (full scans, introspection).
import type { classifySql } from "../parser/engine.js";

type Classified = ReturnType<typeof classifySql>;
type Node = { type?: string; [key: string]: unknown };

const QUERY_TYPES = new Set(["select", "union", "union all", "with", "with recursive"]);

function collectCteAliases(value: unknown, out: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectCteAliases(item, out);
    return;
  }
  if (!value || typeof value !== "object") return;
  const n = value as Node;
  if (n.type === "with" && Array.isArray(n.bind)) {
    for (const bind of n.bind as Node[]) {
      const alias = (bind?.alias as Node | undefined)?.name;
      if (typeof alias === "string") out.add(alias.toLowerCase());
    }
  } else if (n.type === "with recursive") {
    const alias = (n.alias as Node | undefined)?.name;
    if (typeof alias === "string") out.add(alias.toLowerCase());
  }
  for (const child of Object.values(n)) collectCteAliases(child, out);
}

function withBindings(node: Node): Node[] {
  if (Array.isArray(node.bind)) return (node.bind as Node[]).map((bind) => bind?.statement as Node).filter(Boolean);
  return node.bind && typeof node.bind === "object" ? [node.bind as Node] : [];
}

/** OFFSET-only `limit` objects do not bound a scan; only an explicit LIMIT does. */
function hasRealLimit(node: Node | undefined): boolean {
  if (!node || typeof node !== "object") return false;
  const limit = node.limit as Node | undefined;
  return !!limit && typeof limit === "object" && limit.limit != null;
}

function literalValue(node: unknown): string | null {
  if (!node || typeof node !== "object") return null;
  const n = node as Node;
  if (n.type === "integer" || n.type === "string" || n.type === "boolean") return `${n.type}:${String(n.value)}`;
  return null;
}

/** Constant predicates such as `WHERE true` / `WHERE 1=1` do not bound a scan. */
function isTrivialWhere(where: unknown): boolean {
  if (!where || typeof where !== "object") return false;
  const n = where as Node;
  if (n.type === "boolean" && n.value === true) return true;
  if (n.type === "binary" && (n.op === "=" || n.op === "IS NOT DISTINCT FROM")) {
    const left = literalValue(n.left);
    return left !== null && left === literalValue(n.right);
  }
  return false;
}

function queryIsUnbounded(node: Node | undefined, ctes: Set<string>, inheritedLimit: boolean): boolean {
  if (!node || typeof node !== "object") return false;
  if (node.type === "with" || node.type === "with recursive") {
    // An outer LIMIT bounds derived/CTE reads; an enclosing WHERE does not.
    const outerLimit =
      inheritedLimit || hasRealLimit(node) || hasRealLimit(node.in as Node | undefined);
    for (const bind of withBindings(node)) {
      if (queryIsUnbounded(bind, ctes, outerLimit)) return true;
    }
    return queryIsUnbounded(node.in as Node | undefined, ctes, outerLimit);
  }
  if (node.type === "union" || node.type === "union all") {
    const nextLimit = inheritedLimit || hasRealLimit(node);
    return (
      queryIsUnbounded(node.left as Node | undefined, ctes, nextLimit) ||
      queryIsUnbounded(node.right as Node | undefined, ctes, nextLimit)
    );
  }
  if (node.type === "select") {
    const limitInherited = inheritedLimit || hasRealLimit(node);
    const bounded = limitInherited || (node.where != null && !isTrivialWhere(node.where));
    const from = Array.isArray(node.from) ? (node.from as Node[]) : [];
    for (const item of from) {
      if (!item || typeof item !== "object") continue;
      if (item.type === "table") {
        const rawName = item.name as unknown;
        const name =
          typeof rawName === "string" ? rawName : ((rawName as Node | undefined)?.name as string | undefined);
        if (name && !ctes.has(name.toLowerCase())) {
          if (!bounded) return true;
        }
        if (nodeHasUnboundedQuery(item, ctes, limitInherited)) return true;
      } else if (nodeHasUnboundedQuery(item, ctes, limitInherited)) {
        return true;
      }
    }
    for (const [key, child] of Object.entries(node)) {
      if (key === "from") continue;
      if (nodeHasUnboundedQuery(child, ctes, limitInherited)) return true;
    }
    return false;
  }
  return nodeHasUnboundedQuery(node, ctes, inheritedLimit);
}

function nodeHasUnboundedQuery(value: unknown, ctes: Set<string>, inheritedLimit: boolean): boolean {
  if (Array.isArray(value)) return value.some((item) => nodeHasUnboundedQuery(item, ctes, inheritedLimit));
  if (!value || typeof value !== "object") return false;
  const n = value as Node;
  if (typeof n.type === "string" && QUERY_TYPES.has(n.type)) {
    return queryIsUnbounded(n, ctes, inheritedLimit);
  }
  return Object.values(n).some((child) => nodeHasUnboundedQuery(child, ctes, inheritedLimit));
}

/**
 * A full scan is a read touching at least one base relation with neither a WHERE
 * predicate nor an explicit LIMIT (unbounded read). Bounds inside subqueries,
 * CTEs and UNION branches count; an enclosing LIMIT bounds derived reads while an
 * enclosing WHERE does not make a nested subquery scan bounded.
 */
export function isSqlFullScan(c: Classified): boolean {
  if (c.writes || c.isExplain || !c.inspection.hasSelect || c.scopes.length === 0) return false;
  const last = (c.ast as unknown[])[c.ast.length - 1] as Node | undefined;
  if (!last) return false;
  const ctes = new Set<string>();
  collectCteAliases(c.ast, ctes);
  return queryIsUnbounded(last, ctes, false);
}

const INTROSPECTION_FUNCTIONS = new Set([
  "current_setting",
  "version",
  "current_user",
  "session_user",
  "current_role",
  "current_database",
  "current_schema",
  "pg_backend_pid",
  "pg_conf_load_time",
  "pg_postmaster_start_time",
  "inet_server_addr",
  "inet_server_port",
  "pg_read_file",
  "pg_read_binary_file",
  "pg_ls_dir",
  "pg_stat_file",
]);

const INTROSPECTION_KEYWORDS = new Set(["current_user", "session_user", "current_role", "current_catalog"]);

/** Server/environment information disclosure statements/functions. */
export function isSqlIntrospection(c: Classified): boolean {
  let hit = false;
  const walk = (value: unknown, depth = 0): void => {
    if (hit || depth > 300) return;
    if (Array.isArray(value)) {
      for (const v of value) walk(v, depth + 1);
      return;
    }
    if (!value || typeof value !== "object") return;
    const n = value as Node;
    if (n.type === "show") {
      hit = true;
      return;
    }
    if (n.type === "keyword" && typeof n.keyword === "string") {
      if (INTROSPECTION_KEYWORDS.has(n.keyword.toLowerCase())) {
        hit = true;
        return;
      }
    }
    if (n.type === "call") {
      const fn = (n.function as Node | undefined)?.name;
      if (typeof fn === "string" && INTROSPECTION_FUNCTIONS.has(fn.toLowerCase())) {
        hit = true;
        return;
      }
    }
    for (const child of Object.values(n)) walk(child, depth + 1);
  };
  walk(c.ast);
  return hit;
}

/** Joins across more than one schema (SQL cross-schema read). */
export function sqlCrossesSchemas(c: Classified): boolean {
  if (c.writes || c.scopes.length < 2) return false;
  const schemas = new Set(c.scopes.map((s) => s.schema).filter((s): s is string => !!s));
  return schemas.size > 1;
}
