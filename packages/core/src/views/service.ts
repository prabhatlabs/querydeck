// Saved approved views storage (v2). Engine-agnostic metadata; execution lives in the
// SQL/Mongo slices so the same policy pipeline runs for UI and agents.
//
// Definitions are engine-specific: PostgreSQL views store a raw SQL statement and
// MongoDB views store a database, starting collection and aggregation pipeline.
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.js";
import { QueryDeckError } from "../errors.js";
import { getMongoPolicy, getSqlPolicy } from "../agents/policy.js";
import {
  isSqlSavedViewDefinition,
  type Engine,
  type SavedViewDefinition,
  type SavedViewParam,
  type SavedViewPublic,
} from "@querydeck/types";

interface SavedViewRow {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  engine: "postgres" | "mongodb";
  sql: string | null;
  db: string | null;
  collection: string | null;
  pipeline_json: string | null;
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

function rowDefinition(row: SavedViewRow): SavedViewDefinition {
  if (row.engine === "postgres") {
    return { sql: row.sql ?? "" };
  }
  return {
    db: row.db ?? "",
    collection: row.collection ?? "",
    pipeline: parse<Record<string, unknown>[]>(row.pipeline_json ?? "[]", []),
  };
}

function toPublic(row: SavedViewRow): SavedViewPublic {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    description: row.description,
    engine: row.engine,
    definition: rowDefinition(row),
    params: parse<SavedViewParam[]>(row.params_json, []),
    sharedAgentIds: parse<string[]>(row.shared_agent_ids_json, []),
    ownerAgentId: row.owner_agent_id ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function definitionColumns(engine: Engine, definition: SavedViewDefinition) {
  if (engine === "postgres") {
    return {
      sql: isSqlSavedViewDefinition(definition) ? definition.sql : null,
      db: null,
      collection: null,
      pipelineJson: null,
    };
  }
  if (isSqlSavedViewDefinition(definition)) {
    return { sql: null, db: null, collection: null, pipelineJson: null };
  }
  return {
    sql: null,
    db: definition.db,
    collection: definition.collection,
    pipelineJson: JSON.stringify(definition.pipeline),
  };
}

function workspaceEngine(db: Db, workspaceId: string): Engine {
  const w = db.prepare(`SELECT engine FROM workspaces WHERE id = ?`).get(workspaceId) as
    { engine: Engine } | undefined;
  if (!w) throw new QueryDeckError(`workspace ${workspaceId} not found`, "WORKSPACE_NOT_FOUND", 404);
  return w.engine;
}

function validateSqlDefinitionShape(definition: SavedViewDefinition): void {
  const raw = definition as unknown as Record<string, unknown>;
  const extra = Object.keys(raw).filter((key) => key !== "sql");
  if (extra.length > 0) {
    throw new QueryDeckError(
      `PostgreSQL saved view definition only accepts "sql" (unexpected "${extra[0]}")`,
      "VIEW_INVALID",
      400,
    );
  }
  if (typeof raw.sql !== "string" || raw.sql.trim() === "") {
    throw new QueryDeckError("SQL saved view must define a non-empty sql string", "VIEW_INVALID", 400);
  }
}

function validateMongoDefinitionShape(definition: SavedViewDefinition): void {
  const raw = definition as unknown as Record<string, unknown>;
  const allowed = new Set(["db", "collection", "pipeline"]);
  const extra = Object.keys(raw).filter((key) => !allowed.has(key));
  if (extra.length > 0) {
    throw new QueryDeckError(
      `MongoDB saved view definition only accepts "db", "collection" and "pipeline" (unexpected "${extra[0]}")`,
      "VIEW_INVALID",
      400,
    );
  }
  if (typeof raw.db !== "string" || raw.db.trim() === "" || typeof raw.collection !== "string" || raw.collection.trim() === "") {
    throw new QueryDeckError("MongoDB saved view must define db and collection", "VIEW_INVALID", 400);
  }
  if (!Array.isArray(raw.pipeline) || raw.pipeline.length === 0) {
    throw new QueryDeckError("MongoDB saved view must define a non-empty pipeline", "VIEW_INVALID", 400);
  }
  if (raw.pipeline.some((stage) => !stage || typeof stage !== "object" || Array.isArray(stage))) {
    throw new QueryDeckError("MongoDB saved view pipeline must be an array of stage objects", "VIEW_INVALID", 400);
  }
}

/** Structural validation shared by the human and agent view endpoints. */
export function validateSavedViewShape(engine: Engine, definition: SavedViewDefinition): void {
  if (engine === "postgres") validateSqlDefinitionShape(definition);
  else validateMongoDefinitionShape(definition);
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
  const cols = definitionColumns(row.engine, row.definition);
  try {
    db.prepare(
      `INSERT INTO saved_views
         (id, workspace_id, name, description, engine, sql, db, collection, pipeline_json, params_json, shared_agent_ids_json, owner_agent_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      row.workspaceId,
      name,
      row.description ?? null,
      row.engine,
      cols.sql,
      cols.db,
      cols.collection,
      cols.pipelineJson,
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
  const cols = definitionColumns(current.engine, definition);
  const name = normalizedName(input.name ?? current.name);
  try {
    db.prepare(
      `UPDATE saved_views
       SET name = ?, description = ?, sql = ?, db = ?, collection = ?, pipeline_json = ?, params_json = ?, shared_agent_ids_json = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    ).run(
      name,
      input.description !== undefined ? input.description : current.description,
      cols.sql,
      cols.db,
      cols.collection,
      cols.pipelineJson,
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
  const cols = definitionColumns(engine, definition);
  const name = normalizedName(input.name ?? current.name);
  try {
    db.prepare(
      `UPDATE saved_views
       SET name = ?, description = ?, sql = ?, db = ?, collection = ?, pipeline_json = ?, params_json = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    ).run(
      name,
      input.description !== undefined ? input.description : current.description,
      cols.sql,
      cols.db,
      cols.collection,
      cols.pipelineJson,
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
    | { revoked_at: string | null }
    | undefined;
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
