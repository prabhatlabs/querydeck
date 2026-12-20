// Bulk import request/result shapes shared by the backend endpoints and web UI.
// Imports are human-only (web app) and never exposed as MCP tools.

export type ConflictMode = "error" | "skip" | "upsert";

export type ImportFormat = "csv" | "json" | "ndjson";
export type SqlImportFormat = "csv" | "json";
export type MongoImportFormat = "csv" | "json" | "ndjson";

/** Hard request-body cap for the two import endpoints (bytes). */
export const IMPORT_MAX_BYTES = 25_000_000;

export interface ImportResult {
  duration_ms: number;
  total: number;
  inserted: number;
  updated: number;
  skipped: number;
  summary: string;
}

export interface SqlImportInput {
  workspace: string;
  schema: string;
  table: string;
  format: SqlImportFormat;
  conflict: ConflictMode;
  /** Conflict target for upsert; defaults to the table primary key. */
  conflictColumns?: string[];
  /** Explicit column order for headerless input or JSON rows. */
  columns?: string[];
  /** CSV only: whether the first row contains column names (default true). */
  header?: boolean;
  /** CSV only: treat empty cells as NULL (default true). */
  emptyAsNull?: boolean;
  /** Raw CSV or JSON text (empty array rejected). */
  data: string;
}

export interface MongoImportInput {
  workspace: string;
  db: string;
  collection: string;
  format: MongoImportFormat;
  conflict: ConflictMode;
  /** Explicit column order for headerless CSV. */
  columns?: string[];
  /** CSV only: whether the first row contains field names (default true). */
  header?: boolean;
  /** CSV only: treat empty cells as null (default true). */
  emptyAsNull?: boolean;
  /** CSV only: convert numeric/boolean/null-looking cells (default false). */
  inferTypes?: boolean;
  /** Raw CSV, JSON array, or newline-delimited JSON text. */
  data: string;
}
