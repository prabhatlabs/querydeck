// Personal saved queries: reusable editor snippets, scoped to one workspace and
// only available to the human user. They are never executed server-side, so
// storing one grants no data access; the editor replays it and the normal policy
// pipeline gates the run.
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.js";
import { QueryDeckError } from "../errors.js";
import { requireWorkspace } from "../workspaces/service.js";
import { isSqlSavedQueryDefinition, type Engine, type SavedQueryDefinition, type SavedQueryPublic } from "@querydeck/types";

interface SavedQueryRow {
  id: string;
  workspace_id: string;
  engine: Engine;
  name: string;
  description: string | null;
  definition_json: string;
  created_at: string;
  updated_at: string;
}

function toPublic(row: SavedQueryRow): SavedQueryPublic {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    engine: row.engine,
    name: row.name,
    description: row.description,
    definition: JSON.parse(row.definition_json) as SavedQueryDefinition,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function invalid(message: string): never {
  throw new QueryDeckError(message, "SAVED_QUERY_INVALID", 400);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Structural validation: the definition must match the workspace engine. */
export function validateSavedQueryShape(engine: Engine, definition: SavedQueryDefinition): void {
  const raw = definition as unknown as Record<string, unknown>;
  if (engine === "postgres") {
    const extra = Object.keys(raw).filter((key) => key !== "sql");
    if (extra.length > 0) invalid(`PostgreSQL saved queries only accept "sql" (unexpected "${extra[0]}")`);
    if (!isSqlSavedQueryDefinition(definition) || definition.sql.trim() === "") {
      invalid("SQL saved query must define a non-empty sql string");
    }
    return;
  }

  const allowed = new Set(["mode", "db", "collection", "filter", "projection", "sort", "limit", "skip", "pipeline"]);
  const extra = Object.keys(raw).filter((key) => !allowed.has(key));
  if (extra.length > 0) invalid(`MongoDB saved queries do not accept "${extra[0]}"`);
  const mode = raw.mode ?? "find";
  if (mode !== "find" && mode !== "aggregate") invalid("mode must be find or aggregate");
  if (typeof raw.db !== "string" || raw.db.trim() === "" || typeof raw.collection !== "string" || raw.collection.trim() === "") {
    invalid("MongoDB saved query must define db and collection");
  }
  if (mode === "aggregate") {
    if (!Array.isArray(raw.pipeline) || raw.pipeline.length === 0) {
      invalid("aggregate saved query must define a non-empty pipeline");
    }
    if (raw.pipeline.some((stage) => !isPlainObject(stage))) {
      invalid("pipeline must be an array of stage objects");
    }
    for (const key of ["filter", "projection", "sort", "limit", "skip"]) {
      if (raw[key] !== undefined) invalid(`aggregate saved query does not accept "${key}"`);
    }
    return;
  }
  if (raw.pipeline !== undefined) invalid('find saved query does not accept "pipeline"');
  for (const key of ["filter", "projection", "sort"]) {
    if (raw[key] !== undefined && !isPlainObject(raw[key])) invalid(`${key} must be a JSON object`);
  }
  if (raw.limit !== undefined && (!Number.isInteger(raw.limit) || (raw.limit as number) < 1)) {
    invalid("limit must be a positive integer");
  }
  if (raw.skip !== undefined && (!Number.isInteger(raw.skip) || (raw.skip as number) < 0)) {
    invalid("skip must be a non-negative integer");
  }
}

function normalizedName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) invalid("saved query name must not be empty");
  return trimmed;
}

function rethrowNameConflict(err: unknown, name: string): never {
  const message = String(err instanceof Error ? err.message : err);
  if (message.includes("UNIQUE constraint failed: saved_queries.workspace_id, saved_queries.name")) {
    throw new QueryDeckError(`a saved query named "${name}" already exists in this workspace`, "SAVED_QUERY_EXISTS", 409);
  }
  throw err;
}

export function createSavedQuery(
  db: Db,
  input: {
    workspaceId: string;
    name: string;
    description?: string | null;
    definition: SavedQueryDefinition;
  },
): SavedQueryPublic {
  const engine = requireWorkspace(db, input.workspaceId).engine;
  validateSavedQueryShape(engine, input.definition);
  const id = randomUUID();
  const name = normalizedName(input.name);
  try {
    db.prepare(
      `INSERT INTO saved_queries (id, workspace_id, engine, name, description, definition_json)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, input.workspaceId, engine, name, input.description ?? null, JSON.stringify(input.definition));
  } catch (err) {
    rethrowNameConflict(err, name);
  }
  return getSavedQuery(db, id)!;
}

export function getSavedQuery(db: Db, id: string): SavedQueryPublic | null {
  const row = db.prepare(`SELECT * FROM saved_queries WHERE id = ?`).get(id) as SavedQueryRow | undefined;
  return row ? toPublic(row) : null;
}

export function listSavedQueries(db: Db, workspaceId: string): SavedQueryPublic[] {
  const rows = db
    .prepare(`SELECT * FROM saved_queries WHERE workspace_id = ? ORDER BY updated_at DESC, name`)
    .all(workspaceId) as unknown as SavedQueryRow[];
  return rows.map(toPublic);
}

export function updateSavedQuery(
  db: Db,
  id: string,
  input: {
    name?: string;
    description?: string | null;
    definition?: SavedQueryDefinition;
  },
): SavedQueryPublic | null {
  const current = getSavedQuery(db, id);
  if (!current) return null;
  const definition = input.definition ?? current.definition;
  validateSavedQueryShape(current.engine, definition);
  const name = normalizedName(input.name ?? current.name);
  try {
    db.prepare(
      `UPDATE saved_queries
       SET name = ?, description = ?, definition_json = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    ).run(
      name,
      input.description !== undefined ? input.description : current.description,
      JSON.stringify(definition),
      id,
    );
  } catch (err) {
    rethrowNameConflict(err, name);
  }
  return getSavedQuery(db, id);
}

export function deleteSavedQuery(db: Db, id: string): boolean {
  return Number(db.prepare(`DELETE FROM saved_queries WHERE id = ?`).run(id).changes) > 0;
}
