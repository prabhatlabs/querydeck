// Schema canvas layout — the remembered arrangement of the schema graph:
// where every node sits, which nodes are hidden, plus where the user had the
// canvas scrolled/zoomed to. Purely a UI concern: the graph itself is always
// re-read from the live database, the layout only stores how the user arranged it.

export interface SchemaNodePosition {
  x: number;
  y: number;
}

/** Node id → position. Node ids match the schema-graph node ids. */
export type SchemaNodePositions = Record<string, SchemaNodePosition>;

/** Canvas view: scroll offset (x, y) and zoom level. */
export interface SchemaViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface SchemaLayout {
  workspaceId: string;
  engine: "postgres" | "mongodb";
  /** Postgres schema name or Mongo database name this layout belongs to. */
  scope: string;
  positions: SchemaNodePositions;
  /** Last known canvas view, or null when the user never moved/zoomed. */
  viewport: SchemaViewport | null;
  /** Node ids the user deselected. Empty means every node is shown. */
  hiddenNodes: string[];
  updated_at: string;
}
