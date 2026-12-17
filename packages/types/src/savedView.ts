// Saved approved views (v2). A view is a parameterized, pre-approved query template.
// Agents can run views explicitly shared with them or created by them (while bound to
// the workspace); every run still passes through the normal policy pipeline.

export type SavedViewKind = "sql-table" | "mongo-find" | "mongo-aggregate";
export type SavedViewParamType = "string" | "number" | "boolean";

export interface SavedViewParam {
  name: string;
  type: SavedViewParamType;
  required?: boolean;
  description?: string;
}

export interface SavedViewDefinition {
  kind: SavedViewKind;
  // SQL table view
  schema?: string;
  table?: string;
  columns?: string[];
  where?: Record<string, unknown>;
  orderBy?: { column: string; dir?: "asc" | "desc" } | null;
  // Mongo view
  db?: string;
  collection?: string;
  filter?: Record<string, unknown>;
  projection?: Record<string, unknown>;
  sort?: Record<string, 1 | -1>;
  pipeline?: Record<string, unknown>[];
  limit?: number;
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
