import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "../errors.js";
import { memoryDb, seedWorkspace } from "../testing/db.js";
import {
  createAgent,
  deleteAgent,
  getAgentPublic,
  getAgentWorkspaces,
  hashToken,
  reactivateAgent,
  resolveAgent,
  revokeAgent,
  setWorkspaceBinding,
} from "./identity.js";

describe("agent identity", () => {
  test("tokens are returned once and stored only as a hash", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    const { agent, token } = createAgent(db, "Claude Main", ["ws-1"]);

    expect(token.startsWith("querydeck_")).toBe(true);
    const row = db.prepare(`SELECT token_hash FROM agents WHERE id = ?`).get(agent.id) as { token_hash: string };
    expect(row.token_hash).toBe(hashToken(token));
    expect(row.token_hash).not.toBe(token);
    expect(resolveAgent(db, token)?.id).toBe(agent.id);
  });

  test("duplicate names are rejected", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    createAgent(db, "dup", ["ws-1"]);
    let code: string | undefined;
    try {
      createAgent(db, "dup", ["ws-1"]);
    } catch (err) {
      code = err instanceof QueryDeckError ? err.code : "NON_QUERYDECK";
    }
    expect(code).toBe("AGENT_EXISTS");
  });

  test("revocation is immediate", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    const { agent, token } = createAgent(db, "revoked-agent", ["ws-1"]);
    expect(resolveAgent(db, token)?.id).toBe(agent.id);
    expect(revokeAgent(db, agent.id)).toBe(true);
    expect(resolveAgent(db, token)).toBeNull();
    expect(getAgentPublic(db, agent.id)?.revoked).toBe(true);
  });

  test("getAgentWorkspaces returns id/name/engine and never credentials", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-sql", "postgres");
    seedWorkspace(db, "ws-mongo", "mongodb");
    const { agent } = createAgent(db, "multi", ["ws-sql", "ws-mongo"]);
    const workspaces = getAgentWorkspaces(db, agent.id);
    expect(workspaces.map((w) => w.engine).sort()).toEqual(["mongodb", "postgres"]);
    for (const w of workspaces) {
      expect(Object.keys(w).sort()).toEqual(["engine", "id", "name"]);
    }
  });

  test("setWorkspaceBinding replaces bindings and keeps policies for re-bound workspaces", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    seedWorkspace(db, "ws-2");
    const { agent } = createAgent(db, "rebind", ["ws-1"]);
    setWorkspaceBinding(db, agent.id, ["ws-2"]);
    expect(getAgentPublic(db, agent.id)?.workspaceIds).toEqual(["ws-2"]);
    expect(db.prepare(`SELECT COUNT(*) AS c FROM agent_policies WHERE agent_id = ?`).get(agent.id)).toEqual({ c: 2 });
  });

  test("reactivation clears the revocation and the token works again", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    const { agent, token } = createAgent(db, "reactivate-me", ["ws-1"]);
    revokeAgent(db, agent.id);
    expect(resolveAgent(db, token)).toBeNull();

    expect(reactivateAgent(db, agent.id)).toBe(true);
    expect(getAgentPublic(db, agent.id)?.revoked).toBe(false);
    expect(resolveAgent(db, token)?.id).toBe(agent.id);
    // Already active — nothing to undo.
    expect(reactivateAgent(db, agent.id)).toBe(false);
  });

  test("deletion removes the profile, its bindings and its policies", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    const { agent, token } = createAgent(db, "delete-me", ["ws-1"]);

    expect(deleteAgent(db, agent.id)).toBe(true);
    expect(getAgentPublic(db, agent.id)).toBeNull();
    expect(resolveAgent(db, token)).toBeNull();
    expect(db.prepare(`SELECT COUNT(*) AS c FROM agent_workspaces WHERE agent_id = ?`).get(agent.id)).toEqual({ c: 0 });
    expect(db.prepare(`SELECT COUNT(*) AS c FROM agent_policies WHERE agent_id = ?`).get(agent.id)).toEqual({ c: 0 });
    expect(deleteAgent(db, agent.id)).toBe(false);
  });
});
