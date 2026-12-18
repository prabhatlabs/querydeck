// Saved approved views (v2). A view is a parameterized, pre-approved query template.
// Agents can run views explicitly shared with them or created by them (while bound to
// the workspace); every run still passes through the normal policy pipeline.

export const SQL_VIEW_FILTER_OPS = [
  "eq",
  "ne",
  "lt",
  "lte",
  "gt",
  "gte",
  "like",
  "ilike",
  "contains",
  "starts_with",
  "ends_with",
  "in",
  "is_null",
  "is_not_null",
] as const;

export type SqlViewFilterOp = (typeof SQL_VIEW_FILTER_OPS)[number];

/** One operator clause in a `sql-table` view's `filters` array. */
export interface SqlViewFilter {
  column: string;
  op: SqlViewFilterOp;
  /** Scalar value, `":name"` parameter placeholder, or (for `in`) an array of those. */
  value?: unknown;
}

export type SavedViewKind = "sql-table" | "sql-query" | "mongo-find" | "mongo-aggregate";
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
  filters?: SqlViewFilter[];
  orderBy?: { column: string; dir?: "asc" | "desc" } | null;
  // Raw SQL view (sql-query)
  sql?: string;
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
