// Saved approved views storage (v2). Engine-agnostic metadata; execution lives in the
// SQL/Mongo slices so the same policy pipeline runs for UI and agents.
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.js";
import { QueryDeckError } from "../errors.js";
import type { SavedViewDefinition, SavedViewParam, SavedViewPublic } from "@querydeck/types";

interface SavedViewRow {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  engine: "postgres" | "mongodb";
  definition_json: string;
  params_json: string;
  shared_agent_ids_json: string;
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
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function assertEngineKind(engine: "postgres" | "mongodb", definition: SavedViewDefinition): void {
  const ok = engine === "postgres" ? definition.kind === "sql-table" : definition.kind.startsWith("mongo-");
  if (!ok) {
    throw new QueryDeckError(
      `view kind "${definition.kind}" does not match a ${engine} workspace`,
      "VIEW_KIND_MISMATCH",
      400,
    );
  }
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
  const w = db.prepare(`SELECT engine FROM workspaces WHERE id = ?`).get(input.workspaceId) as
    { engine: "postgres" | "mongodb" } | undefined;
  if (!w) throw new QueryDeckError(`workspace ${input.workspaceId} not found`, "WORKSPACE_NOT_FOUND", 404);
  assertEngineKind(w.engine, input.definition);
  const id = randomUUID();
  db.prepare(
    `INSERT INTO saved_views
       (id, workspace_id, name, description, engine, definition_json, params_json, shared_agent_ids_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.workspaceId,
    input.name.trim(),
    input.description ?? null,
    w.engine,
    JSON.stringify(input.definition),
    JSON.stringify(input.params ?? []),
    JSON.stringify(input.sharedAgentIds ?? []),
  );
  return getSavedView(db, id)!;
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

/** Views explicitly shared with an agent (and on an approved workspace binding). */
export function listSavedViewsForAgent(db: Db, agentId: string): SavedViewPublic[] {
  const rows = db
    .prepare(
      `SELECT sv.* FROM saved_views sv
       JOIN agent_workspaces aw ON aw.workspace_id = sv.workspace_id
       WHERE aw.agent_id = ? AND aw.approval_status = 'approved'
       ORDER BY sv.name`,
    )
    .all(agentId) as unknown as SavedViewRow[];
  return rows.map(toPublic).filter((v) => v.sharedAgentIds.includes(agentId));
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
  assertEngineKind(current.engine, definition);
  db.prepare(
    `UPDATE saved_views SET name = ?, description = ?, definition_json = ?, params_json = ?, shared_agent_ids_json = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
  ).run(
    input.name ?? current.name,
    input.description !== undefined ? input.description : current.description,
    JSON.stringify(definition),
    JSON.stringify(input.params ?? current.params),
    JSON.stringify(input.sharedAgentIds ?? current.sharedAgentIds),
    id,
  );
  return getSavedView(db, id);
}

export function deleteSavedView(db: Db, id: string): boolean {
  return Number(db.prepare(`DELETE FROM saved_views WHERE id = ?`).run(id).changes) > 0;
}

/** True when the view is shared with the agent and bound to the same workspace. */
export function isSavedViewShared(db: Db, view: SavedViewPublic, agentId: string): boolean {
  if (!view.sharedAgentIds.includes(agentId)) return false;
  return !!db
    .prepare(
      `SELECT 1 AS ok FROM agent_workspaces WHERE agent_id = ? AND workspace_id = ? AND approval_status = 'approved'`,
    )
    .get(agentId, view.workspaceId);
}
