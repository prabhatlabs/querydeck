// Saved approved views storage (v2). Engine-agnostic metadata; execution lives in the
// SQL/Mongo slices so the same policy pipeline runs for UI and agents.
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.js";
import { QueryDeckError } from "../errors.js";
import { getMongoPolicy, getSqlPolicy } from "../agents/policy.js";
import { assertNoOpShapedWhere, assertValidSqlFilters } from "./filters.js";
import type { Engine, SavedViewDefinition, SavedViewParam, SavedViewPublic } from "@querydeck/types";

interface SavedViewRow {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  engine: "postgres" | "mongodb";
  definition_json: string;
  params_json: string;
  shared_agent_ids_json: string;
  owner_agent_id: string | null;
  created_at: string;
  updated_at: string;
}

function parse<T>(json: string, fallback: T): T {
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}

function toPublic(row: SavedViewRow): SavedViewPublic {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    description: row.description,
    engine: row.engine,
    definition: parse<SavedViewDefinition>(row.definition_json, { kind: "sql-table" }),
    params: parse<SavedViewParam[]>(row.params_json, []),
    sharedAgentIds: parse<string[]>(row.shared_agent_ids_json, []),
    ownerAgentId: row.owner_agent_id ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function workspaceEngine(db: Db, workspaceId: string): Engine {
  const w = db.prepare(`SELECT engine FROM workspaces WHERE id = ?`).get(workspaceId) as { engine: Engine } | undefined;
  if (!w) throw new QueryDeckError(`workspace ${workspaceId} not found`, "WORKSPACE_NOT_FOUND", 404);
  return w.engine;
}

function assertEngineKind(engine: Engine, definition: SavedViewDefinition): void {
  const ok =
    engine === "postgres"
      ? definition.kind === "sql-table" || definition.kind === "sql-query"
      : definition.kind.startsWith("mongo-");
  if (!ok) {
    throw new QueryDeckError(
      `view kind "${definition.kind}" does not match a ${engine} workspace`,
      "VIEW_KIND_MISMATCH",
      400,
    );
  }
}

const SQL_QUERY_FORBIDDEN_FIELDS = ["schema", "table", "columns", "where", "filters", "orderBy", "limit"] as const;

function validateSqlTableView(definition: SavedViewDefinition): void {
  if (!definition.schema || !definition.table) {
    throw new QueryDeckError("SQL saved view must define kind=sql-table, schema and table", "VIEW_INVALID", 400);
  }
  if (definition.sql !== undefined) {
    throw new QueryDeckError(
      `sql-table saved view must not define "sql" — use kind=sql-query for raw SQL`,
      "VIEW_INVALID",
      400,
    );
  }
  assertNoOpShapedWhere(definition.where);
  if (definition.filters !== undefined) assertValidSqlFilters(definition.filters);
}

function validateSqlQueryView(definition: SavedViewDefinition): void {
  if (typeof definition.sql !== "string" || definition.sql.trim() === "") {
    throw new QueryDeckError("sql-query saved view must define a non-empty sql string", "VIEW_INVALID", 400);
  }
  for (const field of SQL_QUERY_FORBIDDEN_FIELDS) {
    if (definition[field] !== undefined) {
      throw new QueryDeckError(
        `sql-query saved view must not define "${field}" — put the query in "sql"`,
        "VIEW_INVALID",
        400,
      );
    }
  }
}

/** Structural validation shared by the human and agent view endpoints. */
export function validateSavedViewShape(engine: Engine, definition: SavedViewDefinition): void {
  assertEngineKind(engine, definition);
  if (definition.kind === "sql-table") {
    validateSqlTableView(definition);
    return;
  }
  if (definition.kind === "sql-query") {
    validateSqlQueryView(definition);
    return;
  }
  if (definition.sql !== undefined || definition.filters !== undefined) {
    throw new QueryDeckError(
      `Mongo saved views do not accept "sql" or "filters" — use filter/pipeline`,
      "VIEW_INVALID",
      400,
    );
  }
  if (!definition.db || !definition.collection) {
    throw new QueryDeckError("Mongo saved view must define db and collection", "VIEW_INVALID", 400);
  }
  if (definition.kind === "mongo-aggregate" && (!definition.pipeline || definition.pipeline.length === 0)) {
    throw new QueryDeckError("aggregate view must define a pipeline", "VIEW_INVALID", 400);
  }
}

function normalizedName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new QueryDeckError("view name must not be empty", "VIEW_INVALID", 400);
  return trimmed;
}

function rethrowNameConflict(err: unknown, name: string): never {
  const message = String(err instanceof Error ? err.message : err);
  if (message.includes("UNIQUE constraint failed: saved_views.workspace_id, saved_views.name")) {
    throw new QueryDeckError(`a saved view named "${name}" already exists in this workspace`, "VIEW_EXISTS", 409);
  }
  throw err;
}

function insertSavedViewRow(
  db: Db,
  row: {
    workspaceId: string;
    name: string;
    description?: string | null;
    engine: Engine;
    definition: SavedViewDefinition;
    params?: SavedViewParam[];
    sharedAgentIds?: string[];
    ownerAgentId?: string | null;
  },
): SavedViewPublic {
  const id = randomUUID();
  const name = normalizedName(row.name);
  try {
    db.prepare(
      `INSERT INTO saved_views
         (id, workspace_id, name, description, engine, definition_json, params_json, shared_agent_ids_json, owner_agent_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      row.workspaceId,
      name,
      row.description ?? null,
      row.engine,
      JSON.stringify(row.definition),
      JSON.stringify(row.params ?? []),
      JSON.stringify(row.sharedAgentIds ?? []),
      row.ownerAgentId ?? null,
    );
  } catch (err) {
    rethrowNameConflict(err, name);
  }
  return getSavedView(db, id)!;
}

export function createSavedView(
  db: Db,
  input: {
    workspaceId: string;
    name: string;
    description?: string;
    definition: SavedViewDefinition;
    params?: SavedViewParam[];
    sharedAgentIds?: string[];
  },
): SavedViewPublic {
  const engine = workspaceEngine(db, input.workspaceId);
  validateSavedViewShape(engine, input.definition);
  return insertSavedViewRow(db, {
    ...input,
    engine,
    sharedAgentIds: input.sharedAgentIds ?? [],
    ownerAgentId: null,
  });
}

/** Agent-created views are owned by the creating agent and never self-shared. */
export function createAgentSavedView(
  db: Db,
  agentId: string,
  input: {
    workspaceId: string;
    name: string;
    description?: string;
    definition: SavedViewDefinition;
    params?: SavedViewParam[];
  },
): SavedViewPublic {
  assertAgentActive(db, agentId);
  const engine = boundWorkspaceEngine(db, agentId, input.workspaceId);
  validateSavedViewShape(engine, input.definition);
  assertAgentCanManageViews(db, agentId, input.workspaceId, engine);
  return insertSavedViewRow(db, {
    ...input,
    engine,
    sharedAgentIds: [],
    ownerAgentId: agentId,
  });
}

export function getSavedView(db: Db, id: string): SavedViewPublic | null {
  const row = db.prepare(`SELECT * FROM saved_views WHERE id = ?`).get(id) as SavedViewRow | undefined;
  return row ? toPublic(row) : null;
}

export function listSavedViews(db: Db, workspaceId?: string): SavedViewPublic[] {
  const rows = workspaceId
    ? (db
        .prepare(`SELECT * FROM saved_views WHERE workspace_id = ? ORDER BY name`)
        .all(workspaceId) as unknown as SavedViewRow[])
    : (db.prepare(`SELECT * FROM saved_views ORDER BY name`).all() as unknown as SavedViewRow[]);
  return rows.map(toPublic);
}

/** Views shared with an agent or owned by it, on a workspace the agent is bound to. */
export function listSavedViewsForAgent(db: Db, agentId: string, workspaceId?: string): SavedViewPublic[] {
  const clauses = ["aw.agent_id = ?"];
  const params: string[] = [agentId];
  if (workspaceId) {
    clauses.push("sv.workspace_id = ?");
    params.push(workspaceId);
  }
  const rows = db
    .prepare(
      `SELECT sv.* FROM saved_views sv
       JOIN agent_workspaces aw ON aw.workspace_id = sv.workspace_id
       WHERE ${clauses.join(" AND ")}
       ORDER BY sv.name`,
    )
    .all(...params) as unknown as SavedViewRow[];
  return rows.map(toPublic).filter((v) => v.ownerAgentId === agentId || v.sharedAgentIds.includes(agentId));
}

export function updateSavedView(
  db: Db,
  id: string,
  input: {
    name?: string;
    description?: string | null;
    definition?: SavedViewDefinition;
    params?: SavedViewParam[];
    sharedAgentIds?: string[];
  },
): SavedViewPublic | null {
  const current = getSavedView(db, id);
  if (!current) return null;
  const definition = input.definition ?? current.definition;
  validateSavedViewShape(current.engine, definition);
  const name = normalizedName(input.name ?? current.name);
  try {
    db.prepare(
      `UPDATE saved_views SET name = ?, description = ?, definition_json = ?, params_json = ?, shared_agent_ids_json = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    ).run(
      name,
      input.description !== undefined ? input.description : current.description,
      JSON.stringify(definition),
      JSON.stringify(input.params ?? current.params),
      JSON.stringify(input.sharedAgentIds ?? current.sharedAgentIds),
      id,
    );
  } catch (err) {
    rethrowNameConflict(err, name);
  }
  return getSavedView(db, id);
}

/** Update a view the agent owns; sharing stays human-controlled. */
export function updateAgentSavedView(
  db: Db,
  agentId: string,
  viewId: string,
  input: {
    name?: string;
    description?: string | null;
    definition?: SavedViewDefinition;
    params?: SavedViewParam[];
  },
): SavedViewPublic {
  assertAgentActive(db, agentId);
  const current = getSavedView(db, viewId);
  if (!current) throw new QueryDeckError("saved view not found", "VIEW_NOT_FOUND", 404);
  if (current.ownerAgentId !== agentId) {
    throw QueryDeckError.blocked("only the agent that created this view can edit it", "VIEW_NOT_OWNED", 403);
  }
  const engine = boundWorkspaceEngine(db, agentId, current.workspaceId);
  assertAgentCanManageViews(db, agentId, current.workspaceId, engine);
  const definition = input.definition ?? current.definition;
  validateSavedViewShape(engine, definition);
  const name = normalizedName(input.name ?? current.name);
  try {
    db.prepare(
      `UPDATE saved_views SET name = ?, description = ?, definition_json = ?, params_json = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    ).run(
      name,
      input.description !== undefined ? input.description : current.description,
      JSON.stringify(definition),
      JSON.stringify(input.params ?? current.params),
      viewId,
    );
  } catch (err) {
    rethrowNameConflict(err, name);
  }
  return getSavedView(db, viewId)!;
}

export function deleteSavedView(db: Db, id: string): boolean {
  return Number(db.prepare(`DELETE FROM saved_views WHERE id = ?`).run(id).changes) > 0;
}

export function deleteAgentSavedView(db: Db, agentId: string, viewId: string): boolean {
  assertAgentActive(db, agentId);
  const current = getSavedView(db, viewId);
  if (!current) throw new QueryDeckError("saved view not found", "VIEW_NOT_FOUND", 404);
  if (current.ownerAgentId !== agentId) {
    throw QueryDeckError.blocked("only the agent that created this view can delete it", "VIEW_NOT_OWNED", 403);
  }
  const engine = boundWorkspaceEngine(db, agentId, current.workspaceId);
  assertAgentCanManageViews(db, agentId, current.workspaceId, engine);
  return deleteSavedView(db, viewId);
}

function hasAgentBinding(db: Db, agentId: string, workspaceId: string): boolean {
  return !!db
    .prepare(`SELECT 1 AS ok FROM agent_workspaces WHERE agent_id = ? AND workspace_id = ?`)
    .get(agentId, workspaceId);
}

function assertAgentActive(db: Db, agentId: string): void {
  const row = db.prepare(`SELECT revoked_at FROM agents WHERE id = ?`).get(agentId) as
    { revoked_at: string | null } | undefined;
  if (!row || row.revoked_at) {
    throw QueryDeckError.blocked("agent not found or revoked", "AGENT_REVOKED", 401);
  }
}

function boundWorkspaceEngine(db: Db, agentId: string, workspaceId: string): Engine {
  const row = db
    .prepare(
      `SELECT w.engine FROM workspaces w
       JOIN agent_workspaces aw ON aw.workspace_id = w.id
       WHERE aw.agent_id = ? AND aw.workspace_id = ?`,
    )
    .get(agentId, workspaceId) as { engine: Engine } | undefined;
  if (!row) {
    throw QueryDeckError.blocked(
      `agent ${agentId} is not bound to workspace ${workspaceId}`,
      "WORKSPACE_NOT_BOUND",
      403,
    );
  }
  return row.engine;
}

/** Whether the agent's policy enables saved-view management in this workspace. */
export function agentCanManageViews(db: Db, agentId: string, workspaceId: string, engine: Engine): boolean {
  const policy =
    engine === "postgres" ? getSqlPolicy(db, agentId, workspaceId) : getMongoPolicy(db, agentId, workspaceId);
  return policy.controls.views.manage === true;
}

export function assertAgentCanManageViews(db: Db, agentId: string, workspaceId: string, engine: Engine): void {
  if (!agentCanManageViews(db, agentId, workspaceId, engine)) {
    throw QueryDeckError.blocked(
      `saved-view management is not enabled for agent ${agentId} in workspace ${workspaceId}`,
      "VIEW_MANAGE_DISABLED",
      403,
    );
  }
}

/** True when the view is shared with the agent and bound to the same workspace. */
export function isSavedViewShared(db: Db, view: SavedViewPublic, agentId: string): boolean {
  if (!view.sharedAgentIds.includes(agentId)) return false;
  return hasAgentBinding(db, agentId, view.workspaceId);
}

/** True when the view is owned by the agent and bound to the same workspace. */
export function isSavedViewOwnedByAgent(db: Db, view: SavedViewPublic, agentId: string): boolean {
  if (view.ownerAgentId !== agentId) return false;
  return hasAgentBinding(db, agentId, view.workspaceId);
}

/** Shared with the agent or created by it, while it remains bound to the workspace. */
export function canAgentUseSavedView(db: Db, view: SavedViewPublic, agentId: string): boolean {
  return isSavedViewShared(db, view, agentId) || isSavedViewOwnedByAgent(db, view, agentId);
}
