// Saved SQL views (v2): a restricted, parameterized table read (`sql-table`) or a
// read-only raw SQL statement (`sql-query`). Parameters are bound, never interpolated;
// the normal executeQuery pipeline then applies policy/limits.
import {
  QueryDeckError,
  evalSqlOperation,
  getSqlPolicy,
  resolveTemplateValue,
  resolveViewParams,
  sqlObjectAllowed,
  type Db,
} from "@querydeck/core";
import type { Actor, SavedViewDefinition, SavedViewParam, SavedViewPublic } from "@querydeck/types";
import { quoteIdentifier } from "../ident.js";
import { classifySql, opOf } from "../parser/engine.js";
import { enforceSqlPolicy } from "../parser/guard.js";
import { executeQuery } from "../query/executor.js";
import { compileSqlFilters } from "./filters.js";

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

/** Highest positional `$n` referenced by the SQL, or 0 when it has no parameters. */
function maxSqlParameter(classified: ClassifiedSql): number {
  let max = 0;
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (!value || typeof value !== "object") return;
    const node = value as { type?: unknown; name?: unknown };
    if (node.type === "parameter" && typeof node.name === "string") {
      const match = /^\$(\d+)$/.exec(node.name);
      if (match) max = Math.max(max, Number(match[1]));
    }
    Object.values(value as Record<string, unknown>).forEach(walk);
  };
  walk(classified.ast);
  return max;
}

function sqlTableViewQuery(
  definition: SavedViewDefinition,
  resolved: Record<string, unknown>,
): { sql: string; values: unknown[] } {
  if (!definition.schema || !definition.table) {
    throw new QueryDeckError("SQL saved view must define kind=sql-table, schema and table", "VIEW_INVALID", 400);
  }
  const columns =
    definition.columns && definition.columns.length > 0 ? definition.columns.map(quoteIdentifier).join(", ") : "*";
  const resolve = (raw: unknown) => resolveTemplateValue(raw, resolved);
  const clauses: string[] = [];
  const values: unknown[] = [];
  for (const [column, raw] of Object.entries(definition.where ?? {})) {
    clauses.push(`${quoteIdentifier(column)} = $${values.length + 1}`);
    values.push(resolve(raw));
  }
  const compiled = compileSqlFilters(definition.filters, resolve, values.length);
  clauses.push(...compiled.clauses);
  values.push(...compiled.values);
  const where = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
  const order = definition.orderBy
    ? ` ORDER BY ${quoteIdentifier(definition.orderBy.column)} ${definition.orderBy.dir === "desc" ? "DESC" : "ASC"}`
    : "";
  const limit = definition.limit ? ` LIMIT ${Math.max(1, Math.floor(definition.limit))}` : "";
  const sql = `SELECT ${columns} FROM ${quoteIdentifier(definition.schema)}.${quoteIdentifier(definition.table)}${where}${order}${limit}`;
  return { sql, values };
}

function sqlRawViewQuery(
  definition: SavedViewDefinition,
  params: SavedViewParam[],
  resolved: Record<string, unknown>,
): { sql: string; values: unknown[] } {
  if (typeof definition.sql !== "string" || definition.sql.trim() === "") {
    throw new QueryDeckError("sql-query saved view must define a non-empty sql string", "VIEW_INVALID", 400);
  }
  const classified = classifyViewSql(definition.sql);
  assertSqlViewReadOnly(classified);
  const maxParam = maxSqlParameter(classified);
  if (maxParam > params.length) {
    throw new QueryDeckError(
      `sql-query references $${maxParam} but only ${params.length} parameter(s) are declared`,
      "VIEW_INVALID",
      400,
    );
  }
  const values = params.slice(0, maxParam).map((param) => resolved[param.name]);
  return { sql: definition.sql, values };
}

function sqlViewQuery(
  definition: SavedViewDefinition,
  params: SavedViewParam[],
  resolved: Record<string, unknown>,
): { sql: string; values: unknown[] } {
  if (definition.kind === "sql-table") return sqlTableViewQuery(definition, resolved);
  if (definition.kind === "sql-query") return sqlRawViewQuery(definition, params, resolved);
  throw new QueryDeckError(`SQL saved view must define kind=sql-table or kind=sql-query`, "VIEW_INVALID", 400);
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
  const params = resolveViewParams(view.params, inputParams);
  const { sql, values } = sqlViewQuery(view.definition, view.params, params);
  return executeQuery(db, actor, view.workspaceId, sql, values);
}

/**
 * Structural validation of an agent- or human-authored SQL view (no db, no policy):
 * query shape, read-only classification, placeholder count and filter shape.
 * Uses the same query builder as execution.
 */
export function validateSqlSavedViewDefinition(definition: SavedViewDefinition, params: SavedViewParam[] = []): void {
  if (definition.kind !== "sql-table" && definition.kind !== "sql-query") {
    throw new QueryDeckError(`unsupported SQL view kind "${definition.kind}"`, "VIEW_INVALID", 400);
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
  const policy = getSqlPolicy(db, agentId, workspaceId);
  const sample = sampleParams(params);
  const { sql } = sqlViewQuery(definition, params, sample);
  const classified = classifyViewSql(sql);
  assertSqlViewReadOnly(classified);
  const scopeChecks =
    definition.kind === "sql-query"
      ? classified.scopes.map((scope) => ({ schema: scope.schema, table: scope.table }))
      : [{ schema: definition.schema, table: definition.table }];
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
}
