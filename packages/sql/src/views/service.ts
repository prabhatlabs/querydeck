// Saved SQL views (v2): a restricted, parameterized table read. Parameters are bound,
// never interpolated; the normal executeQuery pipeline then applies policy/limits.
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

function sqlViewQuery(
  definition: SavedViewDefinition,
  resolveValue: (raw: unknown) => unknown,
): { sql: string; values: unknown[] } {
  if (definition.kind !== "sql-table" || !definition.schema || !definition.table) {
    throw new QueryDeckError("SQL saved view must define kind=sql-table, schema and table", "VIEW_INVALID", 400);
  }
  const columns =
    definition.columns && definition.columns.length > 0 ? definition.columns.map(quoteIdentifier).join(", ") : "*";
  const clauses: string[] = [];
  const values: unknown[] = [];
  for (const [column, raw] of Object.entries(definition.where ?? {})) {
    clauses.push(`${quoteIdentifier(column)} = $${values.length + 1}`);
    values.push(resolveValue(raw));
  }
  const where = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
  const order = definition.orderBy
    ? ` ORDER BY ${quoteIdentifier(definition.orderBy.column)} ${definition.orderBy.dir === "desc" ? "DESC" : "ASC"}`
    : "";
  const limit = definition.limit ? ` LIMIT ${Math.max(1, Math.floor(definition.limit))}` : "";
  const sql = `SELECT ${columns} FROM ${quoteIdentifier(definition.schema)}.${quoteIdentifier(definition.table)}${where}${order}${limit}`;
  return { sql, values };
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
  const { sql, values } = sqlViewQuery(view.definition, (raw) => resolveTemplateValue(raw, params));
  return executeQuery(db, actor, view.workspaceId, sql, values);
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
  const { sql } = sqlViewQuery(definition, (raw) => resolveTemplateValue(raw, sample));
  const scope = { schema: definition.schema, table: definition.table };
  const ev = evalSqlOperation(policy, "read", scope);
  if (!ev.allowed) {
    throw QueryDeckError.blocked(`read denied by agent policy (${ev.rule})`, "POLICY_DENIED", 403);
  }
  if (!sqlObjectAllowed(policy, scope)) {
    throw QueryDeckError.blocked(
      `object "${scope.schema}.${scope.table}" is not allowed by policy`,
      "OBJECT_DENIED",
      403,
    );
  }
  const classified = classifySql(sql);
  if (opOf(classified.types) !== "read" || classified.writes) {
    throw new QueryDeckError("saved views must be read-only", "VIEW_INVALID", 400);
  }
  enforceSqlPolicy(policy, classified, sql);
}
