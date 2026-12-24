export interface DatabaseRow {
  name: string;
  size_on_disk: number;
}
export interface CollectionRow {
  name: string;
}

export interface CreateCollectionInput {
  db: string;
  collection: string;
}

export type DropCollectionInput = CreateCollectionInput;

export interface MongoIndexKey {
  field: string;
  direction: 1 | -1;
}

export interface MongoCreateIndexInput {
  db: string;
  collection: string;
  name?: string;
  keys: MongoIndexKey[];
  unique?: boolean;
}

export interface MongoDropIndexInput {
  db: string;
  collection: string;
  name: string;
}

export interface MongoDropDatabaseInput {
  db: string;
}

export interface MongoRenameCollectionInput {
  db: string;
  collection: string;
  newName: string;
}

export interface MongoExplainInput {
  db: string;
  collection: string;
  mode: "find" | "aggregate";
  filter?: Record<string, unknown>;
  projection?: Record<string, unknown>;
  sort?: Record<string, 1 | -1>;
  pipeline?: Record<string, unknown>[];
  /** Client-generated id used to cancel this operation from the editor. */
  requestId?: string;
}

export interface MongoExplainResponse {
  duration_ms: number;
  plan: unknown;
}

/** One replayable Mongo editor operation from the unified log. */
export interface MongoHistoryEntry {
  id: number;
  ts: string;
  duration_ms: number | null;
  status: import("./engine.js").RecordStatus;
  /** `{ mode, db, collection, ...editorBody }` as written by the executor. */
  detail: Record<string, unknown>;
}

export interface DescribeCollection {
  namespace: string;
  count: number | null;
  size_bytes: number | null;
  avg_obj_size: number | null;
  indexes: Array<{ name: string; key: Record<string, unknown>; unique: boolean }>;
  sample: Record<string, unknown>[];
}

export interface FindInput {
  db: string;
  collection: string;
  filter?: Record<string, unknown>;
  projection?: Record<string, unknown>;
  sort?: Record<string, 1 | -1>;
  hint?: Record<string, 1 | -1>;
  limit?: number;
  skip?: number;
  /** Client-generated id used to cancel the operation from the editor. */
  requestId?: string;
}

export interface FindResponse {
  query_id: string;
  duration_ms: number;
  total: number;
  count: number;
  limit: number;
  skip: number;
  documents: Record<string, unknown>[];
  truncated?: boolean;
  next_offset?: number | null;
}

export interface AggregateInput {
  db: string;
  collection: string;
  pipeline: Record<string, unknown>[];
  /** Client-generated id used to cancel the operation from the editor. */
  requestId?: string;
}

export interface AggregateResponse {
  query_id: string;
  duration_ms: number;
  count: number;
  documents: Record<string, unknown>[];
  truncated?: boolean;
  next_offset?: number | null;
}

export interface CountResponse {
  count: number;
  duration_ms: number;
}

export interface MongoDistinctInput {
  db: string;
  collection: string;
  field: string;
  filter?: Record<string, unknown>;
}

export interface MongoDistinctResponse {
  values: unknown[];
  duration_ms: number;
}

export type MongoWriteOp = "insert" | "update" | "delete";

export type MongoSortDir = 1 | -1;

export interface MongoSchemaField {
  name: string;
  types: string[];
}

export interface MongoSchemaCollection {
  name: string;
  fields: MongoSchemaField[];
  indexes: Array<{ name: string; key: Record<string, unknown>; unique: boolean }>;
}

export interface MongoSchemaGraph {
  db: string;
  collections: MongoSchemaCollection[];
}

/** Pure BSON value classifier shared by the Mongo explorer service and the web UI. */
export function inferMongoType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (value instanceof Date) return "date";
  if (typeof value === "object") return "object";
  return typeof value;
}
