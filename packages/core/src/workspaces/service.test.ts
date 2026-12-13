import { describe, expect, test } from "bun:test";
import { memoryDb, seedWorkspace } from "../testing/db.js";
import { deleteWorkspace } from "./service.js";

/** Rows in `table` that reference `workspaceId` — for the FK tables only. */
function referencingRows(db: ReturnType<typeof memoryDb>, table: string, workspaceId: string): number {
  return (db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE workspace_id = ?`).get(workspaceId) as { n: number }).n;
}

describe("deleteWorkspace", () => {
  test("removes rows in every table with an FK to workspaces, then the workspace", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db, "ws-1");
    const other = seedWorkspace(db, "ws-2");
    db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES (?, ?, ?)`).run("a1", "a1", "hash");
    for (const id of [ws, other]) {
      db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES (?, ?)`).run("a1", id);
      db.prepare(`INSERT INTO agent_policies (agent_id, workspace_id, policy_json) VALUES (?, ?, ?)`).run(
        "a1",
        id,
        "{}",
      );
      // saved_views has been an FK to workspaces since v2 — deleting a workspace that
      // has saved views used to die here with `FOREIGN KEY constraint failed`.
      db.prepare(
        `INSERT INTO saved_views (id, workspace_id, name, engine, definition_json) VALUES (?, ?, ?, 'postgres', '{}')`,
      ).run(`view-${id}`, id, `view-${id}`);
      // schema_layouts is an FK to workspaces too (remembered canvas positions).
      db.prepare(
        `INSERT INTO schema_layouts (workspace_id, engine, scope, positions_json) VALUES (?, 'postgres', 'public', '{}')`,
      ).run(id);
    }

    expect(deleteWorkspace(db, ws)).toBe(true);

    expect(db.prepare(`SELECT id FROM workspaces WHERE id = ?`).get(ws)).toBeUndefined();
    for (const table of ["agent_workspaces", "agent_policies", "saved_views", "schema_layouts"]) {
      expect(referencingRows(db, table, ws)).toBe(0);
      expect(referencingRows(db, table, other)).toBe(1);
    }
    // The agent itself and the other workspace survive.
    expect(db.prepare(`SELECT id FROM agents WHERE id = 'a1'`).get()).toBeTruthy();
    expect(deleteWorkspace(db, ws)).toBe(false);
  });
});
