// DBHub — Shared core: SQLite app database via node:sqlite (spec §4, §9.3).
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { SCHEMA } from "./schema.js";

export const DEFAULT_DB_PATH = join(homedir(), ".dbhub", "dbhub.db");
const dbPath = process.env.DBHUB_DB_PATH ?? DEFAULT_DB_PATH;

export function openDb() {
  mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`);
  db.exec(SCHEMA);
  return db;
}
