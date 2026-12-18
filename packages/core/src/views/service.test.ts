import { describe, expect, test } from "bun:test";
import { DEFAULT_SQL_POLICY, type SqlViewFilter } from "@querydeck/types";
import { SqlPolicySchema } from "@querydeck/types/zod";
import { memoryDb, seedWorkspace } from "../testing/db.js";
import { setPolicy } from "../agents/policy.js";
import type { Db } from "../db/client.js";
import {
  canAgentUseSavedView,
  createAgentSavedView,
  createSavedView,
  deleteAgentSavedView,
  getSavedView,
  listSavedViewsForAgent,
  updateAgentSavedView,
} from "./service.js";

function seedAgent(db: Db, id: string, workspaceIds: string[]): void {
  db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES (?, ?, ?)`).run(id, id, `hash-${id}`);
  for (const workspaceId of workspaceIds) {
    db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES (?, ?)`).run(id, workspaceId);
  }
}

function policyWithManage(manage: boolean) {
  const policy = structuredClone(DEFAULT_SQL_POLICY);
  policy.controls.views = { manage };
  return policy;
}

function sqlDefinition(table = "users") {
  return { kind: "sql-table" as const, schema: "public", table, columns: ["id"] };
}

describe("agent saved views", () => {
  test("controls.views defaults to manage=false when absent from a legacy policy", () => {
    const legacy = structuredClone(DEFAULT_SQL_POLICY) as unknown as { controls: Record<string, unknown> };
    delete legacy.controls.views;
    const parsed = SqlPolicySchema.parse(legacy);
    expect(parsed.controls.views).toEqual({ manage: false });
  });

  test("creating a view is rejected unless the workspace policy enables view management", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    seedAgent(db, "a1", [ws]);
    setPolicy(db, "a1", ws, policyWithManage(false));
    expect(() =>
      createAgentSavedView(db, "a1", { workspaceId: ws, name: "mine", definition: sqlDefinition() }),
    ).toThrow(/view management/i);
  });

  test("owned views are private to the creating agent and usable while bound", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    seedAgent(db, "a1", [ws]);
    seedAgent(db, "a2", [ws]);
    setPolicy(db, "a1", ws, policyWithManage(true));
    setPolicy(db, "a2", ws, policyWithManage(true));

    const view = createAgentSavedView(db, "a1", { workspaceId: ws, name: "mine", definition: sqlDefinition() });
    expect(view.ownerAgentId).toBe("a1");
    expect(view.sharedAgentIds).toEqual([]);

    expect(listSavedViewsForAgent(db, "a1").map((v) => v.id)).toEqual([view.id]);
    expect(listSavedViewsForAgent(db, "a2")).toEqual([]);
    expect(canAgentUseSavedView(db, view, "a1")).toBe(true);
    expect(canAgentUseSavedView(db, view, "a2")).toBe(false);

    createSavedView(db, {
      workspaceId: ws,
      name: "shared",
      definition: sqlDefinition("orders"),
      sharedAgentIds: ["a2"],
    });
    expect(listSavedViewsForAgent(db, "a2").map((v) => v.name)).toEqual(["shared"]);
    expect(listSavedViewsForAgent(db, "a2", "other-ws")).toEqual([]);
  });

  test("updates and deletes are owner-only and leave sharing human-controlled", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    seedAgent(db, "a1", [ws]);
    seedAgent(db, "a2", [ws]);
    setPolicy(db, "a1", ws, policyWithManage(true));
    const view = createAgentSavedView(db, "a1", { workspaceId: ws, name: "mine", definition: sqlDefinition() });
    db.prepare(`UPDATE saved_views SET shared_agent_ids_json = ? WHERE id = ?`).run('["a2"]', view.id);

    const updated = updateAgentSavedView(db, "a1", view.id, { name: "renamed", description: "note" });
    expect(updated.name).toBe("renamed");
    expect(updated.sharedAgentIds).toEqual(["a2"]);

    expect(() => updateAgentSavedView(db, "a2", view.id, { name: "steal" })).toThrow(/created this view/i);
    expect(() => deleteAgentSavedView(db, "a2", view.id)).toThrow(/created this view/i);

    expect(deleteAgentSavedView(db, "a1", view.id)).toBe(true);
    expect(getSavedView(db, view.id)).toBeNull();
  });

  test("unbinding blocks listing and management immediately", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    seedAgent(db, "a1", [ws]);
    setPolicy(db, "a1", ws, policyWithManage(true));
    const view = createAgentSavedView(db, "a1", { workspaceId: ws, name: "mine", definition: sqlDefinition() });

    db.prepare(`DELETE FROM agent_workspaces WHERE agent_id = ?`).run("a1");
    expect(listSavedViewsForAgent(db, "a1")).toEqual([]);
    expect(canAgentUseSavedView(db, view, "a1")).toBe(false);
    expect(() =>
      createAgentSavedView(db, "a1", { workspaceId: ws, name: "another", definition: sqlDefinition() }),
    ).toThrow(/not bound/i);
  });

  test("duplicate names in the same workspace fail with VIEW_EXISTS", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    seedAgent(db, "a1", [ws]);
    setPolicy(db, "a1", ws, policyWithManage(true));
    createAgentSavedView(db, "a1", { workspaceId: ws, name: "mine", definition: sqlDefinition() });
    expect(() =>
      createAgentSavedView(db, "a1", { workspaceId: ws, name: "mine", definition: sqlDefinition() }),
    ).toThrow(/already exists/i);
  });

  test("definition shape is validated on create and update", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    seedAgent(db, "a1", [ws]);
    setPolicy(db, "a1", ws, policyWithManage(true));
    expect(() =>
      createAgentSavedView(db, "a1", {
        workspaceId: ws,
        name: "bad",
        definition: { kind: "sql-table", schema: "public" },
      }),
    ).toThrow(/must define/i);
    expect(() =>
      createAgentSavedView(db, "a1", {
        workspaceId: ws,
        name: "bad-kind",
        definition: { kind: "mongo-find", db: "app", collection: "users" },
      }),
    ).toThrow(/does not match/i);
  });

  test("rejects op-shaped where clauses and malformed filters", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const base = { kind: "sql-table" as const, schema: "public", table: "users" };
    expect(() =>
      createSavedView(db, {
        workspaceId: ws,
        name: "op-where",
        definition: { ...base, where: { name: { op: "ilike", value: "%b%" } } },
      }),
    ).toThrow(/filters/);
    expect(() =>
      createSavedView(db, {
        workspaceId: ws,
        name: "bad-op",
        definition: { ...base, filters: [{ column: "name", op: "regex", value: "x" } as unknown as SqlViewFilter] },
      }),
    ).toThrow(/filters\[0\]/);
    expect(() =>
      createSavedView(db, {
        workspaceId: ws,
        name: "missing-value",
        definition: { ...base, filters: [{ column: "name", op: "eq" }] },
      }),
    ).toThrow(/requires a value/);
  });

  test("validates sql-query shape and kind field exclusivity", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const mongoWs = seedWorkspace(db, "ws-mongo", "mongodb");
    expect(() => createSavedView(db, { workspaceId: ws, name: "no-sql", definition: { kind: "sql-query" } })).toThrow(
      /non-empty sql/,
    );
    expect(() =>
      createSavedView(db, {
        workspaceId: ws,
        name: "mixed",
        definition: { kind: "sql-query", sql: "SELECT 1", schema: "public" },
      }),
    ).toThrow(/must not define "schema"/);
    expect(() =>
      createSavedView(db, {
        workspaceId: ws,
        name: "mixed-2",
        definition: { ...sqlDefinition(), sql: "SELECT 1" },
      }),
    ).toThrow(/must not define "sql"/);
    expect(() =>
      createSavedView(db, {
        workspaceId: mongoWs,
        name: "mongo-filters",
        definition: { kind: "mongo-find", db: "app", collection: "users", filters: [] },
      }),
    ).toThrow(/do not accept/);
    const raw = createSavedView(db, {
      workspaceId: ws,
      name: "raw",
      definition: { kind: "sql-query", sql: "SELECT id FROM public.users" },
    });
    expect(raw.definition.kind).toBe("sql-query");
  });
});
