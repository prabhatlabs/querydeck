// QueryDeck — Shared core: SQLite app database via node:sqlite (spec §4, §9.3).
// SINGLETON: one connection per process. A fresh database is created from the canonical
// schema on first open; foreign_keys=ON makes FK cascades effective.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { SCHEMA } from "./schema.js";

export const DEFAULT_DB_PATH = join(homedir(), ".querydeck", "querydeck.db");
const dbPath = process.env.QUERYDECK_DB_PATH ?? DEFAULT_DB_PATH;

export type Db = DatabaseSync;

let instance: Db | null = null;

export function openDb(): Db {
  if (instance) return instance;
  mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`);
  // Existing local databases predate the engine-specific saved-view columns; the old
  // JSON-definition rows are not migrated, so the table is recreated from SCHEMA.
  const savedViewColumns = db.prepare(`PRAGMA table_info(saved_views)`).all() as { name: string }[];
  if (savedViewColumns.some((column) => column.name === "definition_json")) {
    db.exec(`DROP TABLE saved_views`);
  }
  db.exec(SCHEMA);
  // Existing local databases predate columns added to the canonical schema.
  const layoutColumns = db.prepare(`PRAGMA table_info(schema_layouts)`).all() as { name: string }[];
  if (!layoutColumns.some((column) => column.name === "hidden_nodes_json")) {
    db.exec(`ALTER TABLE schema_layouts ADD COLUMN hidden_nodes_json TEXT NOT NULL DEFAULT '[]'`);
  }
  const workspaceColumns = db.prepare(`PRAGMA table_info(workspaces)`).all() as { name: string }[];
  if (!workspaceColumns.some((column) => column.name === "connect_timeout_ms")) {
    db.exec(`ALTER TABLE workspaces ADD COLUMN connect_timeout_ms INTEGER`);
  }
  if (!workspaceColumns.some((column) => column.name === "tls_config_enc")) {
    db.exec(`ALTER TABLE workspaces ADD COLUMN tls_config_enc TEXT`);
  }
  const logColumns = db.prepare(`PRAGMA table_info(query_log)`).all() as { name: string }[];
  if (!logColumns.some((column) => column.name === "detail_json")) {
    db.exec(`ALTER TABLE query_log ADD COLUMN detail_json TEXT`);
  }
  const spoolColumns = db.prepare(`PRAGMA table_info(result_pages)`).all() as { name: string }[];
  if (!spoolColumns.some((column) => column.name === "scopes_json")) {
    db.exec(`ALTER TABLE result_pages ADD COLUMN scopes_json TEXT NOT NULL DEFAULT '[]'`);
  }
  instance = db;
  return db;
}
