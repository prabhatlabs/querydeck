import { describe, expect, test } from "bun:test";
import type { Engine } from "@querydeck/types";
import { QueryDeckError } from "../errors.js";
import { memoryDb, seedWorkspace } from "../testing/db.js";
import { createAgent } from "./identity.js";
import { resolveAgentWorkspaceRef } from "./workspace-ref.js";

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
    return undefined;
  } catch (err) {
    return err instanceof QueryDeckError ? err.code : "NON_QUERYDECK";
  }
}

function messageOf(fn: () => unknown): string {
  try {
    fn();
    return "";
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

function setup(engine: Engine, ids: string[]) {
  const db = memoryDb();
  for (const id of ids) seedWorkspace(db, id, engine);
  const { agent } = createAgent(db, "ref-agent", ids);
  return { db, agent };
}

describe("resolveAgentWorkspaceRef", () => {
  test("omitted ref defaults to the single bound workspace of the engine", () => {
    const { db, agent } = setup("mongodb", ["m1"]);
    expect(resolveAgentWorkspaceRef(db, agent.id, undefined, "mongodb").id).toBe("m1");
    expect(resolveAgentWorkspaceRef(db, agent.id, "   ", "mongodb").id).toBe("m1");
  });

  test("omitted ref with zero bound workspaces fails closed", () => {
    const { db, agent } = setup("mongodb", ["m1"]);
    expect(codeOf(() => resolveAgentWorkspaceRef(db, agent.id, undefined, "postgres"))).toBe("WORKSPACE_NOT_BOUND");
  });

  test("omitted ref with several bound workspaces requires an explicit id and lists only bound ones", () => {
    const { db, agent } = setup("postgres", ["ws-a", "ws-b"]);
    const code = codeOf(() => resolveAgentWorkspaceRef(db, agent.id, undefined, "postgres"));
    expect(code).toBe("WORKSPACE_AMBIGUOUS");
    const msg = messageOf(() => resolveAgentWorkspaceRef(db, agent.id, undefined, "postgres"));
    expect(msg).toContain("ws-a");
    expect(msg).toContain("ws-b");
  });

  test("exact bound id wins", () => {
    const { db, agent } = setup("postgres", ["ws-a", "ws-b"]);
    expect(resolveAgentWorkspaceRef(db, agent.id, "ws-b", "postgres").id).toBe("ws-b");
  });

  test("display name is accepted when unambiguous, including case-insensitively", () => {
    const { db, agent } = setup("mongodb", ["m1"]);
    expect(resolveAgentWorkspaceRef(db, agent.id, "m1", "mongodb").id).toBe("m1");
    const renamed = db.prepare(`UPDATE workspaces SET name = ? WHERE id = ?`).run("Gluck Dev", "m1");
    expect(renamed.changes).toBe(1);
    expect(resolveAgentWorkspaceRef(db, agent.id, "gluck dev", "mongodb").id).toBe("m1");
  });

  test("ambiguous display name is refused", () => {
    const { db, agent } = setup("postgres", ["ws-a", "ws-b"]);
    db.prepare(`UPDATE workspaces SET name = ? WHERE id = ?`).run("same", "ws-a");
    db.prepare(`UPDATE workspaces SET name = ? WHERE id = ?`).run("same", "ws-b");
    expect(codeOf(() => resolveAgentWorkspaceRef(db, agent.id, "same", "postgres"))).toBe("WORKSPACE_AMBIGUOUS");
  });

  test("wrong-engine bound workspace reports ENGINE_MISMATCH, not a generic not-found", () => {
    const db = memoryDb();
    seedWorkspace(db, "pg", "postgres");
    seedWorkspace(db, "mg", "mongodb");
    const { agent } = createAgent(db, "mixed", ["pg", "mg"]);
    expect(codeOf(() => resolveAgentWorkspaceRef(db, agent.id, "mg", "postgres"))).toBe("ENGINE_MISMATCH");
    expect(codeOf(() => resolveAgentWorkspaceRef(db, agent.id, "pg", "mongodb"))).toBe("ENGINE_MISMATCH");
  });

  test("unknown refs fail closed and never reveal unbound workspaces", () => {
    const db = memoryDb();
    seedWorkspace(db, "bound", "postgres");
    seedWorkspace(db, "hidden-ws", "postgres");
    const { agent } = createAgent(db, "scoped", ["bound"]);
    const code = codeOf(() => resolveAgentWorkspaceRef(db, agent.id, "nope", "postgres"));
    expect(code).toBe("WORKSPACE_NOT_BOUND");
    const msg = messageOf(() => resolveAgentWorkspaceRef(db, agent.id, "nope", "postgres"));
    expect(msg).toContain("bound");
    expect(msg).not.toContain("hidden-ws");
    expect(codeOf(() => resolveAgentWorkspaceRef(db, agent.id, "hidden-ws", "postgres"))).toBe("WORKSPACE_NOT_BOUND");
  });
});
