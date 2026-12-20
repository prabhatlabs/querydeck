import { describe, expect, test } from "bun:test";
import { memoryDb, seedWorkspace } from "../testing/db.js";
import {
  createWorkspace,
  deleteWorkspace,
  duplicateWorkspace,
  getConnectionUri,
  getReplicaUri,
  hasSessionCredentials,
  updateWorkspace,
} from "./service.js";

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
        `INSERT INTO saved_views (id, workspace_id, name, engine, sql) VALUES (?, ?, ?, 'postgres', 'SELECT 1')`,
      ).run(`view-${id}`, id, `view-${id}`);
      db.prepare(
        `INSERT INTO saved_queries (id, workspace_id, engine, name, definition_json)
         VALUES (?, ?, 'postgres', ?, '{"sql":"SELECT 1"}')`,
      ).run(`query-${id}`, id, `query-${id}`);
      // schema_layouts is an FK to workspaces too (remembered canvas positions).
      db.prepare(
        `INSERT INTO schema_layouts (workspace_id, engine, scope, positions_json) VALUES (?, 'postgres', 'public', '{}')`,
      ).run(id);
      db.prepare(`INSERT INTO policy_versions (agent_id, workspace_id, policy_json) VALUES ('a1', ?, '{}')`).run(id);
      db.prepare(
        `INSERT INTO elevation_grants (id, agent_id, workspace_id, ops_json, scopes_json, expires_at)
         VALUES (?, 'a1', ?, '[]', '[]', '2999-01-01T00:00:00.000Z')`,
      ).run(`grant-${id}`, id);
    }

    expect(deleteWorkspace(db, ws)).toBe(true);

    expect(db.prepare(`SELECT id FROM workspaces WHERE id = ?`).get(ws)).toBeUndefined();
    for (const table of [
      "agent_workspaces",
      "agent_policies",
      "policy_versions",
      "elevation_grants",
      "saved_views",
      "saved_queries",
      "schema_layouts",
    ]) {
      expect(referencingRows(db, table, ws)).toBe(0);
      expect(referencingRows(db, table, other)).toBe(1);
    }
    // The agent itself and the other workspace survive.
    expect(db.prepare(`SELECT id FROM agents WHERE id = 'a1'`).get()).toBeTruthy();
    expect(deleteWorkspace(db, ws)).toBe(false);
  });
});

describe("duplicateWorkspace", () => {
  test("copies connection settings under a new name without bindings or views", () => {
    const db = memoryDb();
    const primary = "postgres://u:p@127.0.0.1:5432/src";
    const source = createWorkspace(db, { name: "source", engine: "postgres", connectionUri: primary });
    db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES ('a1', 'a1', 'hash')`).run();
    db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES ('a1', ?)`).run(source.id);
    db.prepare(
      `INSERT INTO saved_views (id, workspace_id, name, engine, sql) VALUES ('v1', ?, 'v1', 'postgres', 'SELECT 1')`,
    ).run(source.id);

    const copy = duplicateWorkspace(db, source.id, "  source copy  ");
    expect(copy).toMatchObject({ name: "source copy", engine: "postgres", environment: "dev" });
    expect(copy.id).not.toBe(source.id);
    expect(getConnectionUri(db, copy.id)).toBe(primary);
    expect(db.prepare(`SELECT connection_uri_enc FROM workspaces WHERE id = ?`).get(copy.id)).toEqual(
      db.prepare(`SELECT connection_uri_enc FROM workspaces WHERE id = ?`).get(source.id),
    );
    expect(referencingRows(db, "agent_workspaces", copy.id)).toBe(0);
    expect(referencingRows(db, "saved_views", copy.id)).toBe(0);

    expect(duplicateWorkspace(db, source.id).name).toBe("source (copy)");
    expect(() => duplicateWorkspace(db, "missing")).toThrow(/not found/i);
  });

  test("copies session-only credentials in process memory", () => {
    const db = memoryDb();
    const source = createWorkspace(db, {
      name: "session",
      engine: "postgres",
      connectionUri: "postgres://u:p@127.0.0.1:5432/session",
      persistCredentials: false,
    });
    const copy = duplicateWorkspace(db, source.id);
    expect(hasSessionCredentials(copy.id)).toBe(true);
    expect(getConnectionUri(db, copy.id)).toBe("postgres://u:p@127.0.0.1:5432/session");
  });
});

describe("session-only credentials", () => {
  test("changing a URI without persistCredentials keeps the existing storage mode", () => {
    const previousPassphrase = process.env.QUERYDECK_PASSPHRASE;
    process.env.QUERYDECK_PASSPHRASE = "test-session-only-passphrase";
    try {
      const db = memoryDb();
      const primary = "postgres://u:p@127.0.0.1:5432/one";
      const replica = "postgres://u:p@127.0.0.1:5432/replica";
      const ws = createWorkspace(db, {
        name: "session",
        engine: "postgres",
        connectionUri: primary,
        replicaUri: replica,
        persistCredentials: false,
      });
      const storedEnc = () =>
        db
          .prepare(`SELECT connection_uri_enc, replica_uri_enc FROM workspaces WHERE id = ?`)
          .get(ws.id) as { connection_uri_enc: string | null; replica_uri_enc: string | null };

      expect(storedEnc()).toEqual({ connection_uri_enc: null, replica_uri_enc: null });
      expect(hasSessionCredentials(ws.id)).toBe(true);
      expect(hasSessionCredentials(ws.id, "replica")).toBe(true);
      expect(getConnectionUri(db, ws.id)).toBe(primary);
      expect(getReplicaUri(db, ws.id)).toBe(replica);

      const nextPrimary = "postgres://u:p@127.0.0.1:5432/two";
      const nextReplica = "postgres://u:p@127.0.0.1:5432/replica2";
      updateWorkspace(db, ws.id, { connectionUri: nextPrimary, replicaUri: nextReplica });
      expect(storedEnc()).toEqual({ connection_uri_enc: null, replica_uri_enc: null });
      expect(getConnectionUri(db, ws.id)).toBe(nextPrimary);
      expect(getReplicaUri(db, ws.id)).toBe(nextReplica);

      updateWorkspace(db, ws.id, { persistCredentials: true });
      const persisted = storedEnc();
      expect(typeof persisted.connection_uri_enc).toBe("string");
      expect(typeof persisted.replica_uri_enc).toBe("string");
      expect(hasSessionCredentials(ws.id)).toBe(false);
      expect(hasSessionCredentials(ws.id, "replica")).toBe(false);
      expect(getConnectionUri(db, ws.id)).toBe(nextPrimary);

      updateWorkspace(db, ws.id, { persistCredentials: false });
      expect(storedEnc()).toEqual({ connection_uri_enc: null, replica_uri_enc: null });
      expect(hasSessionCredentials(ws.id)).toBe(true);
      expect(getReplicaUri(db, ws.id)).toBe(nextReplica);

      deleteWorkspace(db, ws.id);
      expect(hasSessionCredentials(ws.id)).toBe(false);
    } finally {
      if (previousPassphrase === undefined) delete process.env.QUERYDECK_PASSPHRASE;
      else process.env.QUERYDECK_PASSPHRASE = previousPassphrase;
    }
  });
});
