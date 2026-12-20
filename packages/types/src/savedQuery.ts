// Personal saved queries: reusable editor snippets, scoped to one workspace and
// visible only to the human user. Agents never see them; loading one merely
// refills the editor, so the normal policy pipeline still gates every run.

import type { Engine } from "./engine.js";

/** PostgreSQL saved query: the raw editor SQL. */
export interface SqlSavedQueryDefinition {
  sql: string;
}

/** MongoDB saved query: replays a find or aggregate editor body. */
export interface MongoSavedQueryDefinition {
  mode: "find" | "aggregate";
  db: string;
  collection: string;
  filter?: Record<string, unknown>;
  projection?: Record<string, unknown>;
  sort?: Record<string, unknown>;
  limit?: number;
  skip?: number;
  pipeline?: Record<string, unknown>[];
}

export type SavedQueryDefinition = SqlSavedQueryDefinition | MongoSavedQueryDefinition;

export function isSqlSavedQueryDefinition(
  definition: SavedQueryDefinition,
): definition is SqlSavedQueryDefinition {
  return "sql" in definition;
}

export interface SavedQueryPublic {
  id: string;
  workspaceId: string;
  engine: Engine;
  name: string;
  description: string | null;
  definition: SavedQueryDefinition;
  created_at: string;
  updated_at: string;
}
