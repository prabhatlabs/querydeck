import { describe, expect, test } from "bun:test";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA } from "./schema.js";

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  return db;
}

function tableNames(db: DatabaseSync): string[] {
  return (
    db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
      .all() as {
      name: string;
    }[]
  ).map((r) => r.name);
}

describe("canonical schema", () => {
  test("creates a consistent database with no legacy tables", () => {
    const db = freshDb();
    expect(tableNames(db)).toEqual([
      "agent_policies",
      "agent_workspaces",
      "agents",
      "app_settings",
      "app_user",
      "auth_sessions",
      "elevation_grants",
      "policy_alerts",
      "policy_versions",
      "query_log",
      "result_pages",
      "saved_queries",
      "saved_views",
      "schema_layouts",
      "workspaces",
    ]);
    expect(db.prepare(`PRAGMA integrity_check`).all()).toEqual([{ integrity_check: "ok" }]);
    expect(db.prepare(`PRAGMA foreign_key_check`).all()).toEqual([]);
  });

  test("child rows cascade when an agent or workspace is deleted", () => {
    const db = freshDb();
    db.prepare(`INSERT INTO workspaces (id, name, engine) VALUES ('ws', 'ws', 'postgres')`).run();
    db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES ('a', 'a', 'hash-a')`).run();
    db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES ('a', 'ws')`).run();
    db.prepare(`INSERT INTO agent_policies (agent_id, workspace_id, policy_json) VALUES ('a', 'ws', '{}')`).run();
    db.prepare(`INSERT INTO policy_versions (agent_id, workspace_id, policy_json) VALUES ('a', 'ws', '{}')`).run();
    db.prepare(
      `INSERT INTO elevation_grants (id, agent_id, workspace_id, ops_json, scopes_json, expires_at)
       VALUES ('g', 'a', 'ws', '[]', '[]', '2999-01-01T00:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO saved_views (id, workspace_id, name, engine, sql, owner_agent_id)
       VALUES ('v', 'ws', 'v', 'postgres', 'SELECT 1', 'a')`,
    ).run();
    db.prepare(
      `INSERT INTO saved_queries (id, workspace_id, engine, name, definition_json)
       VALUES ('q', 'ws', 'postgres', 'q', '{"sql":"SELECT 1"}')`,
    ).run();
    db.prepare(
      `INSERT INTO schema_layouts (workspace_id, engine, scope, positions_json) VALUES ('ws', 'postgres', 'public', '{}')`,
    ).run();

    // Deleting the agent keeps its view but clears ownership.
    db.prepare(`DELETE FROM agents WHERE id = 'a'`).run();
    expect(db.prepare(`SELECT COUNT(*) AS n FROM agent_workspaces`).get()).toEqual({ n: 0 });
    expect(db.prepare(`SELECT COUNT(*) AS n FROM agent_policies`).get()).toEqual({ n: 0 });
    expect(db.prepare(`SELECT COUNT(*) AS n FROM policy_versions`).get()).toEqual({ n: 0 });
    expect(db.prepare(`SELECT COUNT(*) AS n FROM elevation_grants`).get()).toEqual({ n: 0 });
    expect(db.prepare(`SELECT owner_agent_id FROM saved_views WHERE id = 'v'`).get()).toEqual({
      owner_agent_id: null,
    });

    // Deleting the workspace removes its remaining child rows.
    db.prepare(`DELETE FROM workspaces WHERE id = 'ws'`).run();
    expect(db.prepare(`SELECT COUNT(*) AS n FROM saved_views`).get()).toEqual({ n: 0 });
    expect(db.prepare(`SELECT COUNT(*) AS n FROM saved_queries`).get()).toEqual({ n: 0 });
    expect(db.prepare(`SELECT COUNT(*) AS n FROM schema_layouts`).get()).toEqual({ n: 0 });
    expect(db.prepare(`PRAGMA foreign_key_check`).all()).toEqual([]);
  });
});
