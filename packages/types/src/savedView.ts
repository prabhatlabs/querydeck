// Saved approved views (v2). A view is a parameterized, pre-approved query template.
// Agents can run views explicitly shared with them or created by them (while bound to
// the workspace); every run still passes through the normal policy pipeline.
//
// The definition format is engine-specific: PostgreSQL views hold one read-only SQL
// statement, MongoDB views hold a database, starting collection and aggregation
// pipeline. Parameters are shared by both engines.

export type SavedViewParamType = "string" | "number" | "boolean";

export interface SavedViewParam {
  name: string;
  type: SavedViewParamType;
  required?: boolean;
  description?: string;
}

/** PostgreSQL view definition: one read-only SQL statement with named `:name` params. */
export interface SqlSavedViewDefinition {
  sql: string;
}

/** MongoDB view definition: aggregation pipeline starting at `db.collection`. */
export interface MongoSavedViewDefinition {
  db: string;
  collection: string;
  pipeline: Record<string, unknown>[];
}

export type SavedViewDefinition = SqlSavedViewDefinition | MongoSavedViewDefinition;

export function isSqlSavedViewDefinition(
  definition: SavedViewDefinition,
): definition is SqlSavedViewDefinition {
  return "sql" in definition;
}

export interface SavedViewPublic {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  engine: "postgres" | "mongodb";
  definition: SavedViewDefinition;
  params: SavedViewParam[];
  sharedAgentIds: string[];
  /** Agent that created this view, or null for a human-created view. */
  ownerAgentId: string | null;
  created_at: string;
  updated_at: string;
}

export interface SavedViewRunInput {
  params?: Record<string, unknown>;
}
