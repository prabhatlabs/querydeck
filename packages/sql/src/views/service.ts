// Saved SQL views (v2): one read-only SQL statement with named `:name` parameter
// placeholders compiled to positional `$1..` bindings. Parameters are bound, never
// interpolated; the normal executeQuery pipeline then applies policy/limits.
import {
  QueryDeckError,
  evalSqlOperation,
  getSqlPolicy,
  resolveViewParams,
  sqlObjectAllowed,
  type Db,
} from "@querydeck/core";
import {
  isSqlSavedViewDefinition,
  type Actor,
  type SavedViewDefinition,
  type SavedViewParam,
  type SavedViewPublic,
  type SqlSavedViewDefinition,
} from "@querydeck/types";
import { classifySql, opOf } from "../parser/engine.js";
import { enforceSqlPolicy } from "../parser/guard.js";
import { executeQuery } from "../query/executor.js";
import { compileSqlPlaceholders } from "./placeholders.js";
import { isSqlIntrospection } from "../query/policy-checks.js";

type ClassifiedSql = ReturnType<typeof classifySql>;

function classifyViewSql(sql: string): ClassifiedSql {
  try {
    return classifySql(sql);
  } catch (err) {
    throw new QueryDeckError(
      `saved view SQL could not be parsed: ${err instanceof Error ? err.message : String(err)}`,
      "VIEW_INVALID",
      400,
    );
  }
}

function assertSqlViewReadOnly(classified: ClassifiedSql): void {
  if (classified.inspection.statementCount !== 1) {
    throw new QueryDeckError("saved view SQL must contain exactly one statement", "VIEW_INVALID", 400);
  }
  if (opOf(classified.types) !== "read" || classified.writes) {
    throw new QueryDeckError("saved views must be read-only", "VIEW_INVALID", 400);
  }
  if (classified.inspection.forUpdate) {
    throw new QueryDeckError("saved view SQL must not use locking clauses (FOR UPDATE/SHARE)", "VIEW_INVALID", 400);
  }
}

function sqlViewQuery(
  definition: SqlSavedViewDefinition,
  params: SavedViewParam[],
  resolved: Record<string, unknown>,
): { sql: string; values: unknown[] } {
  if (typeof definition.sql !== "string" || definition.sql.trim() === "") {
    throw new QueryDeckError("SQL saved view must define a non-empty sql string", "VIEW_INVALID", 400);
  }
  const compiled = compileSqlPlaceholders(definition.sql);
  const declared = new Set(params.map((param) => param.name));
  for (const name of compiled.names) {
    if (!declared.has(name)) {
      throw new QueryDeckError(
        `saved view SQL references undeclared parameter ":${name}"`,
        "VIEW_PARAM_UNKNOWN",
        400,
      );
    }
  }
  const classified = classifyViewSql(compiled.sql);
  assertSqlViewReadOnly(classified);
  const values = compiled.names.map((name) => resolved[name]);
  return { sql: compiled.sql, values };
}

function sampleParams(params: SavedViewParam[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const param of params) {
    out[param.name] = param.type === "number" ? 0 : param.type === "boolean" ? false : "";
  }
  return out;
}

export async function runSqlSavedView(
  db: Db,
  actor: Actor,
  view: SavedViewPublic,
  inputParams: Record<string, unknown> = {},
) {
  if (view.engine !== "postgres") {
    throw new QueryDeckError("this saved view belongs to a MongoDB workspace", "VIEW_ENGINE_MISMATCH", 400);
  }
  if (!isSqlSavedViewDefinition(view.definition)) {
    throw new QueryDeckError("SQL saved view must define a non-empty sql string", "VIEW_INVALID", 400);
  }
  const params = resolveViewParams(view.params, inputParams);
  const { sql, values } = sqlViewQuery(view.definition, view.params, params);
  return executeQuery(db, actor, view.workspaceId, sql, values);
}

/**
 * Structural validation of an agent- or human-authored SQL view (no db, no policy):
 * query shape, read-only classification and placeholder names.
 */
export function validateSqlSavedViewDefinition(
  definition: SavedViewDefinition,
  params: SavedViewParam[] = [],
): void {
  if (!isSqlSavedViewDefinition(definition)) {
    throw new QueryDeckError("PostgreSQL saved view must define a non-empty sql string", "VIEW_INVALID", 400);
  }
  sqlViewQuery(definition, params, sampleParams(params));
}

/**
 * Validate an agent-authored SQL view against the agent's current base policy
 * (elevation grants are time-boxed and cannot justify persistent view metadata).
 * Uses the same parser/statement/object checks as execution.
 */
export function validateSqlSavedViewForAgent(
  db: Db,
  agentId: string,
  workspaceId: string,
  definition: SavedViewDefinition,
  params: SavedViewParam[] = [],
): void {
  if (!isSqlSavedViewDefinition(definition)) {
    throw new QueryDeckError("PostgreSQL saved view must define a non-empty sql string", "VIEW_INVALID", 400);
  }
  const policy = getSqlPolicy(db, agentId, workspaceId);
  const sample = sampleParams(params);
  const { sql } = sqlViewQuery(definition, params, sample);
  const classified = classifyViewSql(sql);
  assertSqlViewReadOnly(classified);
  const scopeChecks = classified.scopes.map((scope) => ({ schema: scope.schema, table: scope.table }));
  for (const scope of scopeChecks) {
    const ev = evalSqlOperation(policy, "read", scope);
    if (!ev.allowed) {
      throw QueryDeckError.blocked(`read denied by agent policy (${ev.rule})`, "POLICY_DENIED", 403);
    }
    if (!sqlObjectAllowed(policy, scope)) {
      const name = scope.schema ? `${scope.schema}.${scope.table}` : scope.table;
      throw QueryDeckError.blocked(`object "${name}" is not allowed by policy`, "OBJECT_DENIED", 403);
    }
  }
  if (scopeChecks.length === 0) {
    const ev = evalSqlOperation(policy, "read");
    if (!ev.allowed) {
      throw QueryDeckError.blocked(`read denied by agent policy (${ev.rule})`, "POLICY_DENIED", 403);
    }
  }
  enforceSqlPolicy(policy, classified, sql);
  if (isSqlIntrospection(classified) && policy.controls.objects.systemDeny) {
    throw QueryDeckError.blocked(
      "server introspection (SHOW / current_user / version / current_setting / file functions) is not allowed in agent saved views",
      "INTROSPECTION_DENIED",
      403,
    );
  }
}
