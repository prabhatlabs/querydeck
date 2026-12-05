// Test-only helpers: an isolated in-memory SQLite database with the real schema.
import { DatabaseSync } from "node:sqlite";
import type { Engine } from "@querydeck/types";
import { SCHEMA } from "../db/schema.js";
import type { Db } from "../db/client.js";

export function memoryDb(): Db {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  return db;
}

export function seedWorkspace(db: Db, id = "ws-1", engine: Engine = "postgres"): string {
  db.prepare(`INSERT INTO workspaces (id, name, engine) VALUES (?, ?, ?)`).run(id, id, engine);
  return id;
}
