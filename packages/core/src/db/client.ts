// QueryDeck — Shared core: SQLite app database via node:sqlite (spec §4, §9.3).
// SINGLETON: one connection per process. openDb() used to create a fresh connection
// and re-run the full schema DDL on every call (including every authenticated request).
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
  db.exec(SCHEMA);

  // Migrations for databases created by earlier versions.
  // (CREATE TABLE IF NOT EXISTS does not add columns to existing tables.)
  const cols = db.prepare(`PRAGMA table_info(workspaces)`).all() as { name: string }[];
  if (!cols.some((c) => c.name === "ssl_mode")) {
    db.exec(`ALTER TABLE workspaces ADD COLUMN ssl_mode TEXT NOT NULL DEFAULT 'prefer'`);
  }

  instance = db;
  return db;
}
