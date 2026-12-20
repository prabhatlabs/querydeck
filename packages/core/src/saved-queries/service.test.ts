import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "../errors.js";
import { memoryDb, seedWorkspace } from "../testing/db.js";
import {
  createSavedQuery,
  deleteSavedQuery,
  getSavedQuery,
  listSavedQueries,
  updateSavedQuery,
  validateSavedQueryShape,
} from "./service.js";

describe("saved queries", () => {
  test("round-trips a SQL saved query through create/list/update/delete", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const created = createSavedQuery(db, {
      workspaceId: ws,
      name: "  Active users ",
      description: "reads users",
      definition: { sql: "SELECT * FROM users WHERE active" },
    });
    expect(created).toMatchObject({
      workspaceId: ws,
      engine: "postgres",
      name: "Active users",
      description: "reads users",
      definition: { sql: "SELECT * FROM users WHERE active" },
    });
    expect(listSavedQueries(db, ws).map((q) => q.id)).toEqual([created.id]);
    expect(getSavedQuery(db, created.id)).toEqual(created);

    const updated = updateSavedQuery(db, created.id, {
      name: "Active users v2",
      definition: { sql: "SELECT id FROM users WHERE active" },
    });
    expect(updated).toMatchObject({ name: "Active users v2", definition: { sql: "SELECT id FROM users WHERE active" } });

    expect(deleteSavedQuery(db, created.id)).toBe(true);
    expect(deleteSavedQuery(db, created.id)).toBe(false);
    expect(listSavedQueries(db, ws)).toEqual([]);
  });

  test("stores Mongo find and aggregate definitions on a Mongo workspace", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db, "ws-mongo", "mongodb");
    const find = createSavedQuery(db, {
      workspaceId: ws,
      name: "recent orders",
      definition: {
        mode: "find",
        db: "shop",
        collection: "orders",
        filter: { status: "paid" },
        sort: { created_at: -1 },
        limit: 50,
      },
    });
    expect(find.engine).toBe("mongodb");
    expect(find.definition).toMatchObject({ mode: "find", collection: "orders", limit: 50 });
    const aggregate = createSavedQuery(db, {
      workspaceId: ws,
      name: "totals",
      definition: { mode: "aggregate", db: "shop", collection: "orders", pipeline: [{ $count: "n" }] },
    });
    expect(aggregate.definition).toEqual({
      mode: "aggregate",
      db: "shop",
      collection: "orders",
      pipeline: [{ $count: "n" }],
    });
  });

  test("rejects a definition that does not match the workspace engine", () => {
    const db = memoryDb();
    const sqlWs = seedWorkspace(db, "ws-sql");
    const mongoWs = seedWorkspace(db, "ws-mongo", "mongodb");
    expect(() =>
      createSavedQuery(db, {
        workspaceId: sqlWs,
        name: "mongo",
        definition: { mode: "find", db: "shop", collection: "orders" },
      }),
    ).toThrow(/only accept "sql"/i);
    expect(() =>
      createSavedQuery(db, { workspaceId: mongoWs, name: "sql", definition: { sql: "SELECT 1" } }),
    ).toThrow(/do not accept "sql"/i);
  });

  test("validates Mongo definition shapes", () => {
    for (const definition of [
      { mode: "find", db: "", collection: "c" },
      { mode: "find", db: "d", collection: "c", pipeline: [] },
      { mode: "aggregate", db: "d", collection: "c" },
      { mode: "aggregate", db: "d", collection: "c", pipeline: [], filter: {} },
      { mode: "find", db: "d", collection: "c", filter: [] },
      { mode: "find", db: "d", collection: "c", limit: 0 },
      { mode: "find", db: "d", collection: "c", skip: -1 },
    ]) {
      expect(() => validateSavedQueryShape("mongodb", definition as never)).toThrow(QueryDeckError);
    }
    expect(() =>
      validateSavedQueryShape("mongodb", { mode: "find", db: "d", collection: "c", filter: { a: 1 } }),
    ).not.toThrow();
    expect(() =>
      validateSavedQueryShape("mongodb", { mode: "aggregate", db: "d", collection: "c", pipeline: [{ $match: {} }] }),
    ).not.toThrow();
  });

  test("rejects duplicate names per workspace and unknown workspaces", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    createSavedQuery(db, { workspaceId: ws, name: "same", definition: { sql: "SELECT 1" } });
    expect(() =>
      createSavedQuery(db, { workspaceId: ws, name: "same", definition: { sql: "SELECT 2" } }),
    ).toThrow(/already exists/i);
    expect(() =>
      createSavedQuery(db, { workspaceId: "missing", name: "x", definition: { sql: "SELECT 1" } }),
    ).toThrow(/not found/i);
  });
});
