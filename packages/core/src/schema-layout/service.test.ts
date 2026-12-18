import { describe, expect, test } from "bun:test";
import { memoryDb, seedWorkspace } from "../testing/db.js";
import { deleteSchemaLayout, getSchemaLayout, saveSchemaLayout } from "./service.js";

describe("schema layout storage", () => {
  test("stores and reads back node positions per workspace and scope", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");

    expect(getSchemaLayout(db, { workspaceId: "ws-1", engine: "postgres", scope: "public" })).toBeNull();

    const saved = saveSchemaLayout(db, {
      workspaceId: "ws-1",
      engine: "postgres",
      scope: "public",
      positions: { "public.users": { x: 10, y: 20 }, "public.orders": { x: 30, y: 40 } },
    });
    expect(saved.positions["public.users"]).toEqual({ x: 10, y: 20 });

    const loaded = getSchemaLayout(db, { workspaceId: "ws-1", engine: "postgres", scope: "public" });
    expect(loaded?.positions).toEqual({ "public.users": { x: 10, y: 20 }, "public.orders": { x: 30, y: 40 } });
  });

  test("stores the canvas view (scroll + zoom) next to the positions", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    saveSchemaLayout(db, {
      workspaceId: "ws-1",
      engine: "postgres",
      scope: "public",
      positions: { a: { x: 1, y: 2 } },
      viewport: { x: -120.5, y: 64.25, zoom: 0.75 },
    });
    const layout = getSchemaLayout(db, { workspaceId: "ws-1", engine: "postgres", scope: "public" });
    expect(layout?.viewport).toEqual({ x: -120.5, y: 64.25, zoom: 0.75 });
  });

  test("a layout without a canvas view reports none", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    saveSchemaLayout(db, {
      workspaceId: "ws-1",
      engine: "postgres",
      scope: "public",
      positions: { a: { x: 1, y: 2 } },
    });
    expect(getSchemaLayout(db, { workspaceId: "ws-1", engine: "postgres", scope: "public" })?.viewport).toBeNull();
  });

  test("stores hidden nodes next to the positions and defaults to none hidden", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    const initial = saveSchemaLayout(db, {
      workspaceId: "ws-1",
      engine: "postgres",
      scope: "public",
      positions: { a: { x: 1, y: 2 } },
    });
    expect(initial.hiddenNodes).toEqual([]);

    const saved = saveSchemaLayout(db, {
      workspaceId: "ws-1",
      engine: "postgres",
      scope: "public",
      positions: { a: { x: 1, y: 2 } },
      hiddenNodes: ["public.users", "public.orders"],
    });
    expect(saved.hiddenNodes).toEqual(["public.users", "public.orders"]);
    expect(getSchemaLayout(db, { workspaceId: "ws-1", engine: "postgres", scope: "public" })?.hiddenNodes).toEqual([
      "public.users",
      "public.orders",
    ]);
  });

  test("malformed hidden nodes are ignored instead of hiding the graph", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    db.prepare(
      `INSERT INTO schema_layouts (workspace_id, engine, scope, positions_json, hidden_nodes_json)
       VALUES ('ws-1', 'postgres', 'public', '{}', '{"nope":true}')`,
    ).run();
    expect(getSchemaLayout(db, { workspaceId: "ws-1", engine: "postgres", scope: "public" })?.hiddenNodes).toEqual([]);
  });

  test("a broken canvas view is ignored instead of crashing the canvas", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    db.prepare(
      `INSERT INTO schema_layouts (workspace_id, engine, scope, positions_json, viewport_json)
       VALUES ('ws-1', 'postgres', 'public', '{}', '{"x":1,"y":2}')`,
    ).run();
    expect(getSchemaLayout(db, { workspaceId: "ws-1", engine: "postgres", scope: "public" })?.viewport).toBeNull();
  });

  test("a second save replaces the layout of the same scope", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    saveSchemaLayout(db, {
      workspaceId: "ws-1",
      engine: "postgres",
      scope: "public",
      positions: { a: { x: 1, y: 1 } },
    });
    saveSchemaLayout(db, {
      workspaceId: "ws-1",
      engine: "postgres",
      scope: "public",
      positions: { a: { x: 5, y: 6 } },
    });
    expect(getSchemaLayout(db, { workspaceId: "ws-1", engine: "postgres", scope: "public" })?.positions).toEqual({
      a: { x: 5, y: 6 },
    });
    // One row per scope, not one per save.
    const rows = db.prepare(`SELECT COUNT(*) AS n FROM schema_layouts`).get() as { n: number };
    expect(rows.n).toBe(1);
  });

  test("scopes and workspaces are kept apart", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    seedWorkspace(db, "ws-2");
    saveSchemaLayout(db, {
      workspaceId: "ws-1",
      engine: "postgres",
      scope: "public",
      positions: { a: { x: 1, y: 1 } },
    });
    saveSchemaLayout(db, {
      workspaceId: "ws-1",
      engine: "postgres",
      scope: "billing",
      positions: { b: { x: 2, y: 2 } },
    });
    saveSchemaLayout(db, {
      workspaceId: "ws-2",
      engine: "postgres",
      scope: "public",
      positions: { c: { x: 3, y: 3 } },
    });

    expect(getSchemaLayout(db, { workspaceId: "ws-1", engine: "postgres", scope: "billing" })?.positions).toEqual({
      b: { x: 2, y: 2 },
    });
    expect(getSchemaLayout(db, { workspaceId: "ws-2", engine: "postgres", scope: "public" })?.positions).toEqual({
      c: { x: 3, y: 3 },
    });
  });

  test("rejects an unknown workspace and an engine mismatch", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1", "postgres");
    expect(() =>
      saveSchemaLayout(db, {
        workspaceId: "nope",
        engine: "postgres",
        scope: "public",
        positions: {},
      }),
    ).toThrow(/not found/);
    expect(() =>
      saveSchemaLayout(db, {
        workspaceId: "ws-1",
        engine: "mongodb",
        scope: "public",
        positions: {},
      }),
    ).toThrow(/workspace is postgres/);
  });

  test("malformed stored positions are ignored instead of crashing the canvas", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    db.prepare(
      `INSERT INTO schema_layouts (workspace_id, engine, scope, positions_json) VALUES (?, 'postgres', ?, ?)`,
    ).run("ws-1", "public", '{"a":{"x":"nope","y":2},"b":{"x":1,"y":2}}');
    expect(getSchemaLayout(db, { workspaceId: "ws-1", engine: "postgres", scope: "public" })?.positions).toEqual({
      b: { x: 1, y: 2 },
    });
  });

  test("deleting a layout falls back to the default grid", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    saveSchemaLayout(db, {
      workspaceId: "ws-1",
      engine: "postgres",
      scope: "public",
      positions: { a: { x: 1, y: 1 } },
    });
    expect(deleteSchemaLayout(db, { workspaceId: "ws-1", engine: "postgres", scope: "public" })).toBe(true);
    expect(getSchemaLayout(db, { workspaceId: "ws-1", engine: "postgres", scope: "public" })).toBeNull();
    expect(deleteSchemaLayout(db, { workspaceId: "ws-1", engine: "postgres", scope: "public" })).toBe(false);
  });
});
