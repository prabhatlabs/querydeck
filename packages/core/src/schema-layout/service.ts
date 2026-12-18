// Schema canvas layout storage — the remembered arrangement of a schema graph per
// workspace and scope (Postgres schema name / Mongo database name): where every node
// sits, which nodes are hidden and the canvas view (scroll + zoom). Engine-agnostic
// metadata: the graph itself is always read live from the target database, this only
// stores how the user arranged it so the canvas opens the way they left it.
import type { Db } from "../db/client.js";
import { QueryDeckError } from "../errors.js";
import type { Engine, SchemaLayout, SchemaNodePositions, SchemaViewport } from "@querydeck/types";

interface SchemaLayoutRow {
  workspace_id: string;
  engine: Engine;
  scope: string;
  positions_json: string;
  viewport_json: string;
  hidden_nodes_json: string;
  updated_at: string;
}

function parsePositions(json: string): SchemaNodePositions {
  try {
    const parsed = JSON.parse(json) as SchemaNodePositions;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: SchemaNodePositions = {};
    for (const [id, pos] of Object.entries(parsed)) {
      if (
        typeof pos?.x === "number" &&
        typeof pos?.y === "number" &&
        Number.isFinite(pos.x) &&
        Number.isFinite(pos.y)
      ) {
        out[id] = { x: pos.x, y: pos.y };
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** A stored view is only usable when all three values are finite numbers. */
function parseViewport(json: string): SchemaViewport | null {
  try {
    const parsed = JSON.parse(json) as Partial<SchemaViewport>;
    if (
      typeof parsed?.x === "number" &&
      typeof parsed?.y === "number" &&
      typeof parsed?.zoom === "number" &&
      Number.isFinite(parsed.x) &&
      Number.isFinite(parsed.y) &&
      Number.isFinite(parsed.zoom) &&
      parsed.zoom > 0
    ) {
      return { x: parsed.x, y: parsed.y, zoom: parsed.zoom };
    }
    return null;
  } catch {
    return null;
  }
}

/** Hidden node ids: non-empty strings, de-duplicated. Missing/broken data means all shown. */
function parseHiddenNodes(json: string | undefined): string[] {
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const id of parsed) {
      if (typeof id === "string" && id.length > 0 && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  } catch {
    return [];
  }
}

function toPublic(row: SchemaLayoutRow): SchemaLayout {
  return {
    workspaceId: row.workspace_id,
    engine: row.engine,
    scope: row.scope,
    positions: parsePositions(row.positions_json),
    viewport: parseViewport(row.viewport_json),
    hiddenNodes: parseHiddenNodes(row.hidden_nodes_json),
    updated_at: row.updated_at,
  };
}

/** The workspace must exist and run the engine the layout is filed under. */
function assertWorkspaceEngine(db: Db, workspaceId: string, engine: Engine): void {
  const w = db.prepare(`SELECT engine FROM workspaces WHERE id = ?`).get(workspaceId) as { engine: Engine } | undefined;
  if (!w) throw new QueryDeckError(`workspace ${workspaceId} not found`, "WORKSPACE_NOT_FOUND", 404);
  if (w.engine !== engine) {
    throw new QueryDeckError(`workspace is ${w.engine}, layout needs ${engine}`, "ENGINE_MISMATCH", 400);
  }
}

/** Stored layout for a scope, or null when the user has never arranged this graph. */
export function getSchemaLayout(
  db: Db,
  input: { workspaceId: string; engine: Engine; scope: string },
): SchemaLayout | null {
  assertWorkspaceEngine(db, input.workspaceId, input.engine);
  const row = db
    .prepare(`SELECT * FROM schema_layouts WHERE workspace_id = ? AND engine = ? AND scope = ?`)
    .get(input.workspaceId, input.engine, input.scope) as SchemaLayoutRow | undefined;
  return row ? toPublic(row) : null;
}

/** Upsert the positions, hidden nodes and canvas view of one scope. */
export function saveSchemaLayout(
  db: Db,
  input: {
    workspaceId: string;
    engine: Engine;
    scope: string;
    positions: SchemaNodePositions;
    viewport?: SchemaViewport | null;
    hiddenNodes?: string[];
  },
): SchemaLayout {
  assertWorkspaceEngine(db, input.workspaceId, input.engine);
  db.prepare(
    `INSERT INTO schema_layouts (workspace_id, engine, scope, positions_json, viewport_json, hidden_nodes_json)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(workspace_id, engine, scope)
     DO UPDATE SET positions_json = excluded.positions_json,
                   viewport_json = excluded.viewport_json,
                   hidden_nodes_json = excluded.hidden_nodes_json,
                   updated_at = CURRENT_TIMESTAMP`,
  ).run(
    input.workspaceId,
    input.engine,
    input.scope,
    JSON.stringify(input.positions ?? {}),
    JSON.stringify(input.viewport ?? null),
    JSON.stringify(input.hiddenNodes ?? []),
  );
  return getSchemaLayout(db, input)!;
}

/** Forget a stored layout (the canvas falls back to the default grid). */
export function deleteSchemaLayout(db: Db, input: { workspaceId: string; engine: Engine; scope: string }): boolean {
  const res = db
    .prepare(`DELETE FROM schema_layouts WHERE workspace_id = ? AND engine = ? AND scope = ?`)
    .run(input.workspaceId, input.engine, input.scope);
  return Number(res.changes) > 0;
}
