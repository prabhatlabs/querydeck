// Relation-kind policy checks (viewOnly), view-base policy checks and function
// volatility checks that need the PostgreSQL catalogue.
import { QueryDeckError, evalSqlOperation, sqlObjectAllowed } from "@querydeck/core";
import type { SqlPolicy } from "@querydeck/types";
import type { PgClient } from "../connection/client.js";
import { quoteIdentifier } from "../ident.js";
import { classifySql } from "../parser/engine.js";
import { isSqlIntrospection } from "./policy-checks.js";
import { runSql } from "./run.js";

const SAFE_SYNTAX_FUNCTIONS = new Set(["coalesce", "nullif", "greatest", "least"]);
const SAFE_VOLATILE_FUNCTIONS = new Set([
  "gen_random_uuid",
  "random",
  "clock_timestamp",
  "timeofday",
  "pg_sleep",
]);

function walkNodes(value: unknown, visit: (node: Record<string, unknown>) => void, depth = 0): void {
  if (depth > 300) return;
  if (Array.isArray(value)) {
    for (const item of value) walkNodes(item, visit, depth + 1);
    return;
  }
  if (!value || typeof value !== "object") return;
  const n = value as Record<string, unknown>;
  visit(n);
  for (const child of Object.values(n)) walkNodes(child, visit, depth + 1);
}

export function sqlFunctionNames(ast: unknown): string[] {
  const out = new Set<string>();
  walkNodes(ast, (n) => {
    if (n.type !== "call") return;
    const fn = n.function as { name?: unknown } | undefined;
    if (typeof fn?.name === "string" && !SAFE_SYNTAX_FUNCTIONS.has(fn.name.toLowerCase())) {
      out.add(fn.name.toLowerCase());
    }
  });
  return [...out];
}

/**
 * Fail closed on volatile/side-effecting SQL functions (nextval, setval, set_config,
 * pg_terminate_backend, ...). Even inside a READ ONLY transaction PostgreSQL permits
 * several of these, so a catalog volatility check is required for agent reads.
 */
export async function assertSqlFunctionsAllowed(
  client: PgClient,
  ast: unknown,
  timeoutMs: number,
): Promise<void> {
  const names = sqlFunctionNames(ast);
  if (names.length === 0) return;
  const rows = (await runSql(
    client,
    timeoutMs,
    `SELECT p.proname AS name, bool_or(p.provolatile = 'v') AS volatile
       FROM pg_proc p
      WHERE p.proname = ANY($1::text[])
      GROUP BY p.proname`,
    [names],
  )) as unknown as Array<{ name: string; volatile: boolean }>;
  const found = new Map(rows.map((r) => [r.name.toLowerCase(), !!r.volatile]));
  for (const name of names) {
    const volatile = found.get(name);
    if (volatile === undefined) {
      throw QueryDeckError.blocked(
        `SQL function "${name}" could not be verified — blocked for agents`,
        "FUNCTION_DENIED",
        403,
      );
    }
    if (volatile && !SAFE_VOLATILE_FUNCTIONS.has(name)) {
      throw QueryDeckError.blocked(
        `side-effecting SQL function "${name}" is not allowed for agents`,
        "FUNCTION_DENIED",
        403,
      );
    }
  }
}

interface ViewColumn {
  schema: string;
  table: string;
  relkind: string;
  def: string | null;
}

async function viewDefinitionsFor(
  client: PgClient,
  scopes: Array<{ schema?: string; table: string }>,
  timeoutMs: number,
): Promise<ViewColumn[]> {
  const refs = scopes.map((s) =>
    s.schema ? `${quoteIdentifier(s.schema)}.${quoteIdentifier(s.table)}` : quoteIdentifier(s.table),
  );
  return (await runSql(
    client,
    timeoutMs,
    `SELECT n.nspname AS schema, c.relname AS table, c.relkind::text AS relkind,
            CASE WHEN c.relkind IN ('v', 'm') THEN pg_get_viewdef(c.oid, true) ELSE NULL END AS def
       FROM unnest($1::text[]) AS ref
       JOIN LATERAL (SELECT to_regclass(ref) AS oid) r ON r.oid IS NOT NULL
       JOIN pg_class c ON c.oid = r.oid
       JOIN pg_namespace n ON n.oid = c.relnamespace`,
    [refs],
  )) as unknown as ViewColumn[];
}

type ClassifiedSql = ReturnType<typeof classifySql>;

function assertViewSourcesAllowed(
  policy: SqlPolicy,
  classified: ClassifiedSql,
): Array<{ schema?: string; table: string }> {
  for (const scope of classified.scopes) {
    const ev = evalSqlOperation(policy, "read", scope);
    const name = scope.schema ? `${scope.schema}.${scope.table}` : scope.table;
    if (!ev.allowed) {
      throw QueryDeckError.blocked(`read denied by agent policy (${ev.rule})`, "POLICY_DENIED", 403);
    }
    if (!sqlObjectAllowed(policy, scope)) {
      throw QueryDeckError.blocked(`object "${name}" is not allowed by policy`, "OBJECT_DENIED", 403);
    }
  }
  if (isSqlIntrospection(classified) && policy.controls.objects.systemDeny) {
    throw QueryDeckError.blocked(
      "server introspection is not allowed in agent view definitions",
      "INTROSPECTION_DENIED",
      403,
    );
  }
  return classified.scopes;
}

/** Validate an agent-authored CREATE VIEW definition before executing the DDL. */
export async function assertSqlCreateViewAllowed(
  client: PgClient,
  sql: string,
  policy: SqlPolicy,
  timeoutMs: number,
): Promise<void> {
  const classified = classifySql(sql);
  const scopes = assertViewSourcesAllowed(policy, classified);
  await assertSqlFunctionsAllowed(client, classified.ast, timeoutMs);
  if (policy.controls.objects.viewOnly && scopes.length > 0) {
    await assertSqlViewsOnly(client, scopes, policy, timeoutMs);
  }
}

/**
 * When querying a view, enforce the policy on the view's underlying relations too,
 * so an agent cannot bypass table/object denies through a view.
 * Under `objects.viewOnly`, views are the intentional exposure layer, so underlying
 * base-table rules are not enforced (restricted DB roles remain the backstop).
 */
export async function assertSqlViewBasesAllowed(
  client: PgClient,
  scopes: Array<{ schema?: string; table: string }>,
  policy: SqlPolicy,
  timeoutMs: number,
  depth = 0,
  seen: Set<string> = new Set(),
): Promise<void> {
  if (depth >= 5 || scopes.length === 0) return;
  const views = await viewDefinitionsFor(client, scopes, timeoutMs);
  const enforceUnderlying = !policy.controls.objects.viewOnly;
  for (const view of views) {
    if (view.relkind !== "v" && view.relkind !== "m") continue;
    const key = `${view.schema}.${view.table}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (view.def) {
      const classified = classifySql(view.def);
      await assertSqlFunctionsAllowed(client, classified.ast, timeoutMs);
      if (enforceUnderlying) {
        assertViewSourcesAllowed(policy, classified);
      }
      await assertSqlViewBasesAllowed(client, classified.scopes, policy, timeoutMs, depth + 1, seen);
    }
  }
}

/**
 * When controls.objects.viewOnly is enabled for an agent, deny direct access to
 * base tables; only views/materialized views may be referenced. Fails closed when
 * the relation cannot be proven to be a view.
 */
export async function assertSqlViewsOnly(
  client: PgClient,
  scopes: Array<{ schema?: string; table: string }>,
  policy: SqlPolicy,
  timeoutMs: number,
): Promise<void> {
  if (!policy.controls.objects.viewOnly) return;
  for (const scope of scopes) {
    const rows = (await runSql(
      client,
      timeoutMs,
      `SELECT c.relkind::text AS relkind
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relname = $1
          AND ($2::text IS NULL OR n.nspname = $2)`,
      [scope.table, scope.schema ?? null],
    )) as unknown as Array<{ relkind: string }>;
    const onlyViews = rows.length > 0 && rows.every((r) => r.relkind === "v" || r.relkind === "m");
    if (!onlyViews) {
      throw QueryDeckError.blocked(
        `object "${scope.schema ? `${scope.schema}.` : ""}${scope.table}" is not a view — this policy is view-only`,
        "VIEW_ONLY_DENIED",
        403,
      );
    }
  }
}
