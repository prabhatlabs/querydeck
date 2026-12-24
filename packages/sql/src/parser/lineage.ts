// SQL output-lineage resolver (audit fix): maps projected result columns back to
// their source relation(s)/column(s) so agent masking can enforce source field
// policy/PII/allow-list rules even through aliases, subqueries, CTEs, joins,
// wildcards, expressions and UNIONs. Ambiguous/unknown shapes fail closed.
import { parse, toSql } from "pgsql-ast-parser";
import { QueryDeckError } from "@querydeck/core";

type Node = { type?: string; [key: string]: unknown };

export interface SqlSourceRef {
  schema?: string;
  table: string;
  column: string;
}

export interface SqlRelationRef {
  schema?: string;
  table: string;
}

interface OrderedProjection {
  key?: string;
  sources: SqlSourceRef[];
  wildcard?: SqlRelationRef[];
  opaque?: boolean;
}

export interface SqlLineage {
  /** Base relations referenced anywhere in the query. */
  relations: SqlRelationRef[];
  /** Explicit output-column -> source-column mappings (keyed exact and lower-case). */
  columns: Map<string, SqlSourceRef[]>;
  /** Base relations expanded by a wildcard projection (runtime column names unknown). */
  wildcardRelations: SqlRelationRef[];
  /** Sources from unnamed/opaque expressions that could not be keyed reliably. */
  opaqueSources: SqlSourceRef[];
  /** Projection order (used to combine UNION branches positionally). */
  ordered: OrderedProjection[];
  /** True when some output lineage could not be proven. */
  opaque: boolean;
}

interface DerivedLineage {
  columns: Map<string, SqlSourceRef[]>;
  wildcardRelations: SqlRelationRef[];
  opaqueSources: SqlSourceRef[];
  ordered: OrderedProjection[];
  relations: SqlRelationRef[];
  opaque: boolean;
}

interface RelInfo {
  alias: string;
  schema?: string;
  table?: string;
  derived?: SqlLineage;
  opaque?: boolean;
}

function emptyLineage(): SqlLineage {
  return {
    relations: [],
    columns: new Map(),
    wildcardRelations: [],
    opaqueSources: [],
    ordered: [],
    opaque: false,
  };
}

function relKey(r: SqlRelationRef): string {
  return `${r.schema ? `${r.schema}.` : ""}${r.table}`.toLowerCase();
}

function pushUniqueRel(list: SqlRelationRef[], rel: SqlRelationRef): void {
  const key = relKey(rel);
  const existing = list.find((r) => relKey(r) === key);
  if (!existing) list.push({ ...rel });
}

function pushUniqueSource(list: SqlSourceRef[], source: SqlSourceRef): void {
  const key = `${source.schema ? `${source.schema}.` : ""}${source.table}.${source.column}`.toLowerCase();
  if (
    !list.some(
      (s) =>
        `${s.schema ? `${s.schema}.` : ""}${s.table}.${s.column}`.toLowerCase() === key,
    )
  ) {
    list.push({ ...source });
  }
}

function addColumnMap(map: Map<string, SqlSourceRef[]>, key: string, sources: SqlSourceRef[]): void {
  const existing = map.get(key);
  if (existing) {
    for (const source of sources) pushUniqueSource(existing, source);
  } else {
    map.set(key, sources.map((s) => ({ ...s })));
  }
  const lower = key.toLowerCase();
  if (lower !== key) {
    const lowerExisting = map.get(lower);
    if (lowerExisting) {
      for (const source of sources) pushUniqueSource(lowerExisting, source);
    } else {
      map.set(lower, sources.map((s) => ({ ...s })));
    }
  }
}

function lookupColumn(map: Map<string, SqlSourceRef[]>, key: string): SqlSourceRef[] | undefined {
  return map.get(key) ?? map.get(key.toLowerCase());
}

function tableRef(v: unknown): { schema?: string; table: string; alias?: string } | null {
  if (!v || typeof v !== "object") return null;
  const n = v as Node;
  if (typeof n.name !== "string") return null;
  return {
    schema: typeof n.schema === "string" ? n.schema : undefined,
    table: n.name,
    alias: typeof n.alias === "string" ? n.alias : undefined,
  };
}

function aliasName(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (v && typeof v === "object") {
    const n = v as Node;
    if (typeof n.name === "string") return n.name;
  }
  return undefined;
}

function collectRefs(value: unknown, out: Node[] = [], depth = 0): Node[] {
  if (depth > 200) return out;
  if (Array.isArray(value)) {
    for (const v of value) collectRefs(v, out, depth + 1);
    return out;
  }
  if (!value || typeof value !== "object") return out;
  const n = value as Node;
  if (n.type === "ref") {
    if (n.name !== "*") out.push(n);
    return out;
  }
  // Nested query expressions are handled as opaque by the caller when encountered.
  if (n.type === "select" || n.type === "union" || n.type === "union all" || n.type === "with" || n.type === "with recursive") return out;
  for (const child of Object.values(n)) collectRefs(child, out, depth + 1);
  return out;
}

/** Collect nested SELECT/UNION/WITH nodes inside an expression (including itself). */
function collectNestedQueries(value: unknown, out: Node[] = [], depth = 0): Node[] {
  if (depth > 200) return out;
  if (Array.isArray(value)) {
    for (const v of value) collectNestedQueries(v, out, depth + 1);
    return out;
  }
  if (!value || typeof value !== "object") return out;
  const n = value as Node;
  if (n.type === "select" || n.type === "union" || n.type === "union all" || n.type === "with" || n.type === "with recursive") {
    out.push(n);
    return out;
  }
  for (const child of Object.values(n)) collectNestedQueries(child, out, depth + 1);
  return out;
}

function andExprs(expressions: Node[]): Node {
  return expressions.reduce((left, right) => ({ type: "binary", op: "AND", left, right }));
}

function normalizeFilterExpr(text: string): Node {
  let parsed: unknown;
  try {
    parsed = parse(`SELECT 1 WHERE ${text}`);
  } catch (err) {
    throw QueryDeckError.blocked(
      `row filter is not valid SQL: ${text} (${err instanceof Error ? err.message : String(err)})`,
      "ROW_FILTER_INVALID",
      500,
    );
  }
  const stmt = (parsed as Node[])[0];
  const where = stmt?.where as Node | undefined;
  if (!where) {
    throw QueryDeckError.blocked(`row filter has no predicate: ${text}`, "ROW_FILTER_INVALID", 500);
  }
  return structuredClone(where);
}

function parseFilterCache(): Map<string, Node> {
  return new Map();
}

function makeWrapper(
  q: { schema?: string; table: string },
  alias: string,
  filterTexts: string[],
  cache: Map<string, Node>,
): Node {
  const exprs = filterTexts.map((text) => {
    let expr = cache.get(text);
    if (!expr) {
      expr = normalizeFilterExpr(text);
      cache.set(text, expr);
    }
    return structuredClone(expr);
  });
  return {
    type: "statement",
    alias,
    statement: {
      type: "select",
      columns: [{ expr: { type: "ref", name: "*" } }],
      from: [{ type: "table", name: { ...(q.schema ? { schema: q.schema } : {}), name: q.table } }],
      where: andExprs(exprs),
    },
  };
}

function cteNamesOf(node: Node): string[] {
  if (node.type === "with recursive") {
    const alias = aliasName(node.alias);
    return alias ? [alias.toLowerCase()] : [];
  }
  if (node.type !== "with" || !Array.isArray(node.bind)) return [];
  const out: string[] = [];
  for (const bind of node.bind as Node[]) {
    const alias = aliasName(bind?.alias);
    if (alias) out.push(alias.toLowerCase());
  }
  return out;
}

function transformNode(
  value: unknown,
  ctes: Set<string>,
  filtersFor: (scope: { schema?: string; table: string }) => string[],
  cache: Map<string, Node>,
  state: { changed: boolean },
  depth = 0,
): unknown {
  if (depth > 200) return value;
  if (Array.isArray(value)) {
    return value.map((v) => transformNode(v, ctes, filtersFor, cache, state, depth + 1));
  }
  if (!value || typeof value !== "object") return value;
  const node = value as Node;
  if (typeof node.type !== "string") {
    for (const [k, v] of Object.entries(node)) {
      node[k] = transformNode(v, ctes, filtersFor, cache, state, depth + 1);
    }
    return node;
  }
  if (node.type === "with" || node.type === "with recursive") {
    const extended = new Set(ctes);
    for (const name of cteNamesOf(node)) extended.add(name);
    if (node.type === "with recursive") {
      node.bind = transformNode(node.bind, extended, filtersFor, cache, state, depth + 1);
    } else if (Array.isArray(node.bind)) {
      for (const bind of node.bind as Node[]) {
        if (bind && typeof bind === "object") {
          bind.statement = transformNode(bind.statement, extended, filtersFor, cache, state, depth + 1);
        }
      }
    }
    node.in = transformNode(node.in, extended, filtersFor, cache, state, depth + 1);
    return node;
  }
  if (node.type === "select") {
    if (Array.isArray(node.from)) {
      node.from = (node.from as Node[]).map((item) => {
        if (!item || typeof item !== "object") return item;
        if (item.type === "table") {
          const ref = tableRef(item.name);
          if (ref) {
            const cteRef = !ref.schema && ctes.has(ref.table.toLowerCase());
            if (!cteRef) {
              const texts = filtersFor({ schema: ref.schema, table: ref.table });
              if (texts.length > 0) {
                state.changed = true;
                const alias = ref.alias ?? ref.table;
                const wrapped = makeWrapper({ schema: ref.schema, table: ref.table }, alias, texts, cache);
                if (item.join) wrapped.join = item.join;
                return wrapped;
              }
            }
          }
          if (item.join) {
            const join = { ...(item.join as Node) };
            if ("on" in join) join.on = transformNode(join.on, ctes, filtersFor, cache, state, depth + 1);
            item.join = join;
          }
          return item;
        }
        if (item.type === "statement") {
          item.statement = transformNode(item.statement, ctes, filtersFor, cache, state, depth + 1);
          if (item.join) {
            const join = { ...(item.join as Node) };
            if ("on" in join) join.on = transformNode(join.on, ctes, filtersFor, cache, state, depth + 1);
            item.join = join;
          }
          return item;
        }
        return transformNode(item, ctes, filtersFor, cache, state, depth + 1);
      });
    }
    for (const [key, child] of Object.entries(node)) {
      if (key === "from") continue;
      node[key] = transformNode(child, ctes, filtersFor, cache, state, depth + 1);
    }
    return node;
  }
  for (const [key, child] of Object.entries(node)) {
    if (key === "alias" || key === "name" || key === "type") continue;
    node[key] = transformNode(child, ctes, filtersFor, cache, state, depth + 1);
  }
  return node;
}

/**
 * Apply SQL row filters to every base relation touched by the read query, inside a
 * derived table over that relation. This keeps predicates bound to the source
 * columns (output aliases cannot spoof them), leaves `SELECT 1`/constant queries
 * untouched, and throws only when a filter itself is malformed.
 */
export function applySqlRowFilters(
  classified: { ast: unknown; inspection: { hasSelect: boolean }; writes: boolean; isExplain: boolean },
  filters: string[] | ((scope: { schema?: string; table: string }) => string[]),
  rawSql?: string,
): string {
  const filterFn =
    typeof filters === "function"
      ? filters
      : (() => filters) as (scope: { schema?: string; table: string }) => string[];
  const hasAny =
    typeof filters === "function"
      ? true
      : filters.length > 0;
  if (!hasAny || !classified.inspection.hasSelect || classified.writes || classified.isExplain) return rawSql ?? "";
  const cache = parseFilterCache();
  const state = { changed: false };
  const ast = structuredClone(classified.ast) as Node[];
  const transformed = ast.map((stmt) => transformNode(stmt, new Set(), filterFn, cache, state, 0));
  if (!state.changed) return rawSql ?? "";
  try {
    return transformed.map((stmt) => toSql.statement(stmt as never)).join("; ");
  } catch (err) {
    throw QueryDeckError.blocked(
      `could not apply row filters to this query: ${err instanceof Error ? err.message : String(err)}`,
      "ROW_FILTER_REQUIRED",
      403,
    );
  }
}

function resolveRefInRel(
  rel: RelInfo,
  column: string,
  lineage: SqlLineage,
): SqlSourceRef[] | null {
  if (rel.table) {
    return [{ schema: rel.schema, table: rel.table, column }];
  }
  if (rel.derived) {
    const mapped = lookupColumn(rel.derived.columns, column);
    if (mapped) return mapped;
    const out: SqlSourceRef[] = [];
    for (const wr of rel.derived.wildcardRelations) {
      pushUniqueSource(out, { schema: wr.schema, table: wr.table, column });
    }
    if (out.length > 0) return out;
    if (rel.derived.opaque) {
      lineage.opaque = true;
      return null;
    }
    return [];
  }
  lineage.opaque = true;
  return null;
}

function resolveRef(
  ref: Node,
  rels: RelInfo[],
  lineage: SqlLineage,
): SqlSourceRef[] {
  const name = typeof ref.name === "string" ? ref.name : "";
  const tableObj = ref.table as Node | undefined;
  const tableName = typeof tableObj?.name === "string" ? tableObj.name : undefined;
  const candidates = tableName
    ? rels.filter(
        (r) =>
          r.alias.toLowerCase() === tableName.toLowerCase() ||
          (r.table ? r.table.toLowerCase() === tableName.toLowerCase() : false),
      )
    : rels;
  if (tableName && candidates.length === 0) {
    linegeOpaqueWithFallback(lineage, name, tableName);
    return [];
  }
  const out: SqlSourceRef[] = [];
  for (const rel of candidates) {
    const resolved = resolveRefInRel(rel, name, lineage);
    if (resolved) {
      for (const source of resolved) pushUniqueSource(out, source);
    }
  }
  return out;
}

function linegeOpaqueWithFallback(lineage: SqlLineage, column: string, table: string): void {
  lineage.opaque = true;
  const fallback = { table, column };
  pushUniqueSource(lineage.opaqueSources, fallback);
}

function relationFromTable(
  item: Node,
  ctes: Map<string, SqlLineage>,
  lineage: SqlLineage,
): RelInfo | null {
  const ref = tableRef(item.name);
  if (!ref) return null;
  const alias = ref.alias ?? ref.table;
  if (!ref.schema) {
    const cte = ctes.get(ref.table.toLowerCase());
    if (cte) {
      for (const rel of cte.relations) pushUniqueRel(lineage.relations, rel);
      return { alias, derived: cte };
    }
  }
  const base = { schema: ref.schema, table: ref.table };
  pushUniqueRel(lineage.relations, base);
  return { alias, schema: ref.schema, table: ref.table };
}

function mergeDerivedIntoLineage(lineage: SqlLineage, derived: SqlLineage): void {
  for (const rel of derived.relations) pushUniqueRel(lineage.relations, rel);
  for (const key of derived.columns.keys()) {
    const sources = derived.columns.get(key) ?? [];
    addColumnMap(lineage.columns, key, sources);
  }
  for (const wr of derived.wildcardRelations) pushUniqueRel(lineage.wildcardRelations, wr);
  for (const source of derived.opaqueSources) pushUniqueSource(lineage.opaqueSources, source);
  if (derived.opaque) lineage.opaque = true;
}

function resolveSelect(node: Node, ctes: Map<string, SqlLineage>): SqlLineage {
  const lineage = emptyLineage();
  const rels: RelInfo[] = [];
  const from = Array.isArray(node.from) ? (node.from as Node[]) : [];
  for (const item of from) {
    if (!item || typeof item !== "object") continue;
    if (item.type === "table") {
      const rel = relationFromTable(item, ctes, lineage);
      if (rel) rels.push(rel);
      else lineage.opaque = true;
    } else if (item.type === "statement") {
      const alias = aliasName(item.alias) ?? `_sub_${rels.length}`;
      const sub = resolveStatement(item.statement as Node, ctes);
      mergeDerivedIntoLineage(lineage, sub);
      rels.push({ alias, derived: sub });
    } else {
      lineage.opaque = true;
      const subAlias = aliasName(item.alias);
      rels.push({ alias: subAlias ?? `_opaque_${rels.length}`, opaque: true });
    }
  }

  const columns = Array.isArray(node.columns) ? (node.columns as Node[]) : [];
  // SELECT with no explicit columns (rare) behaves like `*`.
  const projection = columns.length > 0 ? columns : [{ expr: { type: "ref", name: "*" } }];
  for (const item of projection) {
    if (!item || typeof item !== "object") {
      lineage.opaque = true;
      continue;
    }
    const expr = (item.expr ?? item) as Node;
    if (expr.type === "ref" && expr.name === "*") {
      const qualifier = (expr.table as Node | undefined)?.name;
      const selected = typeof qualifier === "string"
        ? rels.filter(
            (r) =>
              r.alias.toLowerCase() === qualifier.toLowerCase() ||
              (r.table ? r.table.toLowerCase() === qualifier.toLowerCase() : false),
          )
        : rels;
      if (typeof qualifier === "string" && selected.length === 0) lineage.opaque = true;
      const entry: OrderedProjection = { sources: [], wildcard: [] };
      for (const rel of selected) {
        if (rel.table) {
          pushUniqueRel(lineage.wildcardRelations, { schema: rel.schema, table: rel.table });
          pushUniqueRel(entry.wildcard!, { schema: rel.schema, table: rel.table });
        } else if (rel.derived) {
          for (const key of rel.derived.columns.keys()) {
            addColumnMap(lineage.columns, key, rel.derived.columns.get(key) ?? []);
          }
          for (const wr of rel.derived.wildcardRelations) {
            pushUniqueRel(lineage.wildcardRelations, wr);
            pushUniqueRel(entry.wildcard!, wr);
          }
          for (const source of rel.derived.opaqueSources) pushUniqueSource(lineage.opaqueSources, source);
          if (rel.derived.opaque) lineage.opaque = true;
        } else {
          lineage.opaque = true;
        }
      }
      lineage.ordered.push(entry);
      continue;
    }

    const sources: SqlSourceRef[] = [];
    const refs = collectRefs(expr);
    for (const ref of refs) {
      for (const source of resolveRef(ref, rels, lineage)) pushUniqueSource(sources, source);
    }
    // Scalar subqueries / nested query expressions in the projection: trace their
    // output columns back to real source relations so aliases cannot bypass masking.
    let opaqueProjection = false;
    const nested = collectNestedQueries(expr);
    if (nested.length > 0) {
      for (const query of nested) {
        const sub = resolveStatement(query, ctes);
        for (const mapped of sub.columns.values()) {
          for (const source of mapped) pushUniqueSource(sources, source);
        }
        for (const wr of sub.wildcardRelations) {
          pushUniqueSource(sources, { ...wr, column: "*" });
        }
        for (const source of sub.opaqueSources) pushUniqueSource(sources, source);
        if (sub.opaque || sub.wildcardRelations.length > 0) opaqueProjection = true;
      }
      if (sources.length === 0) {
        // Could not prove any source columns: fail closed over every outer relation.
        for (const rel of rels) {
          if (rel.table) pushUniqueSource(sources, { schema: rel.schema, table: rel.table, column: "*" });
        }
        opaqueProjection = true;
      }
      if (opaqueProjection) lineage.opaque = true;
    }
    const alias = aliasName(item.alias);
    let key = alias;
    if (!key && expr.type === "ref" && typeof expr.name === "string" && expr.name !== "*") key = expr.name;
    if (!key && expr.type === "call") {
      const fn = (expr.function as Node | undefined)?.name;
      if (typeof fn === "string") key = fn;
    }
    const entry: OrderedProjection = { key, sources, opaque: opaqueProjection };
    lineage.ordered.push(entry);
    if (key) {
      addColumnMap(lineage.columns, key, sources);
    } else if (sources.length > 0) {
      for (const source of sources) pushUniqueSource(lineage.opaqueSources, source);
      lineage.opaque = true;
    }
  }
  return lineage;
}

function resolveUnion(node: Node, ctes: Map<string, SqlLineage>): SqlLineage {
  const left = resolveStatement(node.left as Node, ctes);
  const right = resolveStatement(node.right as Node, ctes);
  const out = emptyLineage();
  mergeDerivedIntoLineage(out, left);
  for (const rel of right.relations) pushUniqueRel(out.relations, rel);
  for (const wr of right.wildcardRelations) pushUniqueRel(out.wildcardRelations, wr);
  for (const source of right.opaqueSources) pushUniqueSource(out.opaqueSources, source);
  if (right.opaque) out.opaque = true;

  const max = Math.max(left.ordered.length, right.ordered.length);
  for (let i = 0; i < max; i++) {
    const l = left.ordered[i];
    const r = right.ordered[i];
    const key = l?.key ?? r?.key;
    const sources: SqlSourceRef[] = [];
    for (const s of l?.sources ?? []) pushUniqueSource(sources, s);
    for (const s of r?.sources ?? []) pushUniqueSource(sources, s);
    if (key) addColumnMap(out.columns, key, sources);
    else if (sources.length > 0) {
      for (const s of sources) pushUniqueSource(out.opaqueSources, s);
      out.opaque = true;
    }
    if (l?.wildcard || r?.wildcard) {
      const wildcard = [...(l?.wildcard ?? []), ...(r?.wildcard ?? [])];
      for (const wr of wildcard) pushUniqueRel(out.wildcardRelations, wr);
    }
  }
  // Right-side explicit columns that have no positional left match are still
  // possible leaked sources for the same output keys; map by name where possible.
  for (const [key, sources] of right.columns) {
    addColumnMap(out.columns, key, sources);
  }
  return out;
}

function resolveWith(node: Node, ctes: Map<string, SqlLineage>): SqlLineage {
  const nextCtes = new Map(ctes);
  if (node.type === "with recursive") {
    const alias = aliasName(node.alias);
    const stmt = node.bind as Node | undefined;
    if (alias && stmt && typeof stmt === "object") {
      // Resolve the recursive body as a normal query; self references remain
      // opaque relations but every real source relation is still traced/masked.
      nextCtes.set(alias.toLowerCase(), resolveStatement(stmt, nextCtes));
    }
    return resolveStatement(node.in as Node, nextCtes);
  }
  const binds = Array.isArray(node.bind) ? (node.bind as Node[]) : [];
  for (const bind of binds) {
    const alias = aliasName(bind?.alias);
    if (!alias) continue;
    const stmt = bind?.statement as Node | undefined;
    if (!stmt) continue;
    nextCtes.set(alias.toLowerCase(), resolveStatement(stmt, nextCtes));
  }
  return resolveStatement(node.in as Node, nextCtes);
}

function resolveWriteReturning(node: Node, ctes: Map<string, SqlLineage>): SqlLineage {
  const lineage = emptyLineage();
  let table: { schema?: string; table: string; alias?: string } | null = null;
  if (node.type === "update") table = tableRef(node.table);
  else if (node.type === "delete") table = tableRef(node.from);
  else if (node.type === "insert") table = tableRef(node.into);
  const returning = Array.isArray(node.returning) ? (node.returning as Node[]) : [];
  if (!table) {
    lineage.opaque = true;
    return lineage;
  }
  pushUniqueRel(lineage.relations, { schema: table.schema, table: table.table });
  const alias = table.alias ?? table.table;
  const rel: RelInfo = { alias, schema: table.schema, table: table.table };
  for (const item of returning) {
    const expr = (item?.expr ?? item) as Node;
    if (!expr || typeof expr !== "object") continue;
    if (expr.type === "ref" && expr.name === "*") {
      pushUniqueRel(lineage.wildcardRelations, { schema: table.schema, table: table.table });
      lineage.ordered.push({
        sources: [],
        wildcard: [{ schema: table.schema, table: table.table }],
      });
      continue;
    }
    const refs = collectRefs(expr);
    const sources: SqlSourceRef[] = [];
    for (const ref of refs) {
      const resolved = resolveRef(ref, [rel], lineage);
      if (resolved) for (const s of resolved) pushUniqueSource(sources, s);
    }
    const key = aliasName(item.alias) ?? (expr.type === "ref" ? (expr.name as string) : undefined);
    lineage.ordered.push({ key, sources });
    if (key) addColumnMap(lineage.columns, key, sources);
    else if (sources.length > 0) lineage.opaque = true;
  }
  return lineage;
}

function resolveStatement(node: Node | undefined, ctes: Map<string, SqlLineage>): SqlLineage {
  if (!node || typeof node !== "object") return emptyLineage();
  switch (node.type) {
    case "select":
      return resolveSelect(node, ctes);
    case "union":
    case "union all":
      return resolveUnion(node, ctes);
    case "with":
    case "with recursive":
      return resolveWith(node, ctes);
    case "insert":
    case "update":
    case "delete":
      return resolveWriteReturning(node, ctes);
    case "values":
      return emptyLineage();
    default:
      return emptyLineage();
  }
}

/** Build source lineage for the result rows of the parsed statement array. */
export function resolveSqlLineage(ast: unknown): SqlLineage {
  const statements = Array.isArray(ast) ? (ast as Node[]) : [];
  if (statements.length === 0) return emptyLineage();
  if (statements.length === 1) return resolveStatement(statements[0], new Map());
  // Multi-statement: merge all (fail closed for masking when in doubt).
  const out = emptyLineage();
  for (const stmt of statements) {
    const part = resolveStatement(stmt, new Map());
    mergeDerivedIntoLineage(out, part);
  }
  out.opaque = true;
  return out;
}

/** Convenience export for callers that only have SQL text. */
export function resolveSqlLineageFromText(sql: string): SqlLineage {
  const trimmed = sql.trim();
  if (!trimmed) return emptyLineage();
  let parsed: unknown;
  try {
    parsed = parse(trimmed);
  } catch {
    return {
      ...emptyLineage(),
      opaque: true,
    };
  }
  return resolveSqlLineage(parsed);
}
