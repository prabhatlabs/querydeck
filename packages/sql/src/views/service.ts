// Saved SQL views (v2): a restricted, parameterized table read. Parameters are bound,
// never interpolated; the normal executeQuery pipeline then applies policy/limits.
import { QueryDeckError, resolveTemplateValue, resolveViewParams, type Db } from "@querydeck/core";
import type { Actor, SavedViewPublic } from "@querydeck/types";
import { quoteIdentifier } from "../ident.js";
import { executeQuery } from "../query/executor.js";

export async function runSqlSavedView(
  db: Db,
  actor: Actor,
  view: SavedViewPublic,
  inputParams: Record<string, unknown> = {},
) {
  if (view.engine !== "postgres") {
    throw new QueryDeckError("this saved view belongs to a MongoDB workspace", "VIEW_ENGINE_MISMATCH", 400);
  }
  const def = view.definition;
  if (def.kind !== "sql-table" || !def.schema || !def.table) {
    throw new QueryDeckError("SQL saved view must define kind=sql-table, schema and table", "VIEW_INVALID", 400);
  }
  const params = resolveViewParams(view.params, inputParams);
  const columns = def.columns && def.columns.length > 0 ? def.columns.map(quoteIdentifier).join(", ") : "*";
  const clauses: string[] = [];
  const values: unknown[] = [];
  for (const [column, raw] of Object.entries(def.where ?? {})) {
    clauses.push(`${quoteIdentifier(column)} = $${values.length + 1}`);
    values.push(resolveTemplateValue(raw, params));
  }
  const where = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
  const order = def.orderBy
    ? ` ORDER BY ${quoteIdentifier(def.orderBy.column)} ${def.orderBy.dir === "desc" ? "DESC" : "ASC"}`
    : "";
  const limit = def.limit ? ` LIMIT ${Math.max(1, Math.floor(def.limit))}` : "";
  const sql = `SELECT ${columns} FROM ${quoteIdentifier(def.schema)}.${quoteIdentifier(def.table)}${where}${order}${limit}`;
  return executeQuery(db, actor, view.workspaceId, sql, values);
}
