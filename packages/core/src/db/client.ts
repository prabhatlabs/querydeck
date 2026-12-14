// QueryDeck — Shared core: SQLite app database via node:sqlite (spec §4, §9.3).
// SINGLETON: one connection per process. openDb() used to create a fresh connection
// and re-run the full schema DDL on every call (including every authenticated request).
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { SCHEMA } from "./schema.js";
import { migrateToPolicyOnlyGate } from "./migrations.js";

export const DEFAULT_DB_PATH = join(homedir(), ".querydeck", "querydeck.db");
const dbPath = process.env.QUERYDECK_DB_PATH ?? DEFAULT_DB_PATH;

export type Db = DatabaseSync;

let instance: Db | null = null;

/**
 * Remove policy keys that no longer exist from stored policy JSON.
 * The policy schemas are .strict(), so a leftover key makes validation fail and
 * the agent silently falls back to the read-only default — a lockout, not a fix.
 */
export function openDb(): Db {
  if (instance) return instance;
  mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`);
  db.exec(SCHEMA);

  // Additive columns for databases created by earlier v2 dev builds. (CREATE TABLE IF
  // NOT EXISTS never adds columns to an existing table.) v1 policies are validated by
  // the v2 schema and safely fall back to read-only defaults if their shape is stale.
  const ensureColumn = (table: string, column: string, ddl: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  };
  ensureColumn("workspaces", "ssl_mode", "ssl_mode TEXT NOT NULL DEFAULT 'prefer'");
  ensureColumn("workspaces", "environment", "environment TEXT NOT NULL DEFAULT 'dev'");
  ensureColumn("workspaces", "replica_uri_enc", "replica_uri_enc TEXT");
  ensureColumn("agent_workspaces", "target", "target TEXT NOT NULL DEFAULT 'primary'");
  ensureColumn("agent_workspaces", "approval_status", "approval_status TEXT NOT NULL DEFAULT 'approved'");
  ensureColumn("agent_workspaces", "created_at", "created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP");
  ensureColumn("agent_policies", "updated_at", "updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP");
  ensureColumn("schema_layouts", "viewport_json", "viewport_json TEXT NOT NULL DEFAULT '{}'");

  // v3: the approval gate is gone; the policy is the only gate.
  migrateToPolicyOnlyGate(db);
  for (const [column, ddl] of [
    ["target", "target TEXT"],
    ["filter_hash", "filter_hash TEXT"],
    ["rows", "rows INTEGER"],
    ["deny_reason", "deny_reason TEXT"],
    ["rule", "rule TEXT"],
    ["break_glass", "break_glass INTEGER NOT NULL DEFAULT 0"],
    ["query_text_mode", "query_text_mode TEXT"],
    ["query_id", "query_id TEXT"],
    ["cost_estimate", "cost_estimate REAL"],
    ["prev_hash", "prev_hash TEXT"],
    ["row_hash", "row_hash TEXT"],
  ] as const) {
    ensureColumn("query_log", column, ddl);
  }

  instance = db;
  return db;
}
