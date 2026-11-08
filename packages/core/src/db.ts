// DBHub — Shared core: SQLite app database via node:sqlite (spec §4, §9.3).
// Default location: ~/.dbhub/dbhub.db — user-only dir, shared across workspaces
// regardless of cwd (Bun --filter runs each package with its own cwd).
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

export type Engine = "postgres" | "mongodb";

export interface Workspace {
  id: string;
  name: string;
  engine: Engine;
  connection_uri_enc: string | null;
  created_at: string;
}

export interface LogRow {
  id: number;
  ts: string;
  duration_ms: number | null;
  actor_type: "human" | "agent" | "system";
  actor_id: string;
  workspace_id: string | null;
  operation: string;
  policy_decision: "allowed" | "blocked" | "n/a";
  status: "success" | "failure" | "blocked";
  summary: string | null;
}

export const DEFAULT_DB_PATH = join(homedir(), ".dbhub", "dbhub.db");
const dbPath = process.env.DBHUB_DB_PATH ?? DEFAULT_DB_PATH;

export function openDb() {
  mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      engine TEXT NOT NULL CHECK(engine IN ('postgres','mongodb')),
      connection_uri_enc TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS query_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      duration_ms INTEGER,
      actor_type TEXT NOT NULL CHECK(actor_type IN ('human','agent','system')),
      actor_id TEXT NOT NULL,
      workspace_id TEXT,
      operation TEXT NOT NULL,
      policy_decision TEXT NOT NULL CHECK(policy_decision IN ('allowed','blocked','n/a')),
      status TEXT NOT NULL CHECK(status IN ('success','failure','blocked')),
      summary TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_log_ts ON query_log(ts DESC);
    CREATE INDEX IF NOT EXISTS idx_log_actor ON query_log(actor_id);
    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      revoked_at TEXT
    );
    CREATE TABLE IF NOT EXISTS agent_workspaces (
      agent_id TEXT NOT NULL REFERENCES agents(id),
      workspace_id TEXT NOT NULL REFERENCES workspaces(id),
      PRIMARY KEY (agent_id, workspace_id)
    );
    CREATE TABLE IF NOT EXISTS agent_policies (
      agent_id TEXT NOT NULL REFERENCES agents(id),
      workspace_id TEXT NOT NULL REFERENCES workspaces(id),
      policy_json TEXT NOT NULL,
      PRIMARY KEY (agent_id, workspace_id)
    );
  `);
  return db;
}

export function logQuery(
  db: ReturnType<typeof openDb>,
  row: Omit<LogRow, "id" | "ts" | "duration_ms"> & { ts?: string; duration_ms?: number | null },
) {
  db.prepare(
    `INSERT INTO query_log
       (ts, duration_ms, actor_type, actor_id, workspace_id, operation, policy_decision, status, summary)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.ts ?? new Date().toISOString(),
    row.duration_ms ?? null,
    row.actor_type,
    row.actor_id,
    row.workspace_id ?? null,
    row.operation,
    row.policy_decision,
    row.status,
    row.summary ?? null,
  );
}

export function listWorkspaces(db: ReturnType<typeof openDb>): Workspace[] {
  return db.prepare(`SELECT * FROM workspaces ORDER BY created_at DESC`).all() as unknown as Workspace[];
}
