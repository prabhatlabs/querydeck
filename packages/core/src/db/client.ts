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
  db.exec(SCHEMA);
  instance = db;
  return db;
}
