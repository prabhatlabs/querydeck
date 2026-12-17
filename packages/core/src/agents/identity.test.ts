import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "../errors.js";
import { memoryDb, seedWorkspace } from "../testing/db.js";
import {
  createAgent,
  deleteAgent,
  getAgentPublic,
  getAgentToken,
  getAgentWorkspaces,
  hashToken,
  reactivateAgent,
  resolveAgent,
  revokeAgent,
  rotateAgentToken,
  setWorkspaceBinding,
} from "./identity.js";

describe("agent identity", () => {
  test("tokens are stored as a hash plus an encrypted revealable copy", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    const { agent, token } = createAgent(db, "Claude Main", ["ws-1"]);

    expect(token.startsWith("querydeck_")).toBe(true);
    const row = db.prepare(`SELECT token_hash, token_enc FROM agents WHERE id = ?`).get(agent.id) as {
      token_hash: string;
      token_enc: string;
    };
    expect(row.token_hash).toBe(hashToken(token));
    expect(row.token_hash).not.toBe(token);
    expect(row.token_enc).not.toBe(token);
    expect(row.token_enc).not.toContain(token);
    expect(getAgentToken(db, agent.id)).toBe(token);
    expect(resolveAgent(db, token)?.id).toBe(agent.id);
  });

  test("rotating a token invalidates the previous one and reveals the new one", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    const { agent, token } = createAgent(db, "rotate-me", ["ws-1"]);

    const next = rotateAgentToken(db, agent.id);
    expect(next).not.toBe(token);
    expect(resolveAgent(db, token)).toBeNull();
    expect(resolveAgent(db, next)?.id).toBe(agent.id);
    expect(getAgentToken(db, agent.id)).toBe(next);
  });

  test("legacy agents without an encrypted token report TOKEN_UNRECOVERABLE until rotated", () => {
    const db = memoryDb();
    seedWorkspace(db, "ws-1");
    const { agent, token } = createAgent(db, "legacy", ["ws-1"]);
    db.prepare(`UPDATE agents SET token_enc = NULL WHERE id = ?`).run(agent.id);

    let code: string | undefined;
    try {
      getAgentToken(db, agent.id);
    } catch (err) {
      code = err instanceof QueryDeckError ? err.code : "NON_QUERYDECK";
    }
    expect(code).toBe("TOKEN_UNRECOVERABLE");

    const next = rotateAgentToken(db, agent.id);
    expect(getAgentToken(db, agent.id)).toBe(next);
    expect(resolveAgent(db, token)).toBeNull();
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

  test("a binding is effective immediately — there is no approval step", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db, "ws-prod");
    db.prepare(`UPDATE workspaces SET environment = 'prod' WHERE id = ?`).run(ws);
    const { agent } = createAgent(db, "prod-agent", [ws]);

    const binding = db
      .prepare(`SELECT 1 AS ok FROM agent_workspaces WHERE agent_id = ? AND workspace_id = ?`)
      .get(agent.id, ws) as { ok: number } | undefined;
    expect(binding?.ok).toBe(1);
    // And the workspace shows up for the agent right away.
    expect(getAgentWorkspaces(db, agent.id).map((w) => w.id)).toEqual([ws]);
  });

  test("a prod workspace is seeded with a read-only prod policy", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db, "ws-prod");
    db.prepare(`UPDATE workspaces SET environment = 'prod' WHERE id = ?`).run(ws);
    const { agent } = createAgent(db, "prod-agent", [ws]);

    const row = db
      .prepare(`SELECT policy_json FROM agent_policies WHERE agent_id = ? AND workspace_id = ?`)
      .get(agent.id, ws) as { policy_json: string };
    const policy = JSON.parse(row.policy_json) as {
      environment: string;
      preset: string;
      operations: Record<string, boolean>;
      limits: { maxRows: number };
    };

    expect(policy.environment).toBe("prod");
    expect(policy.preset).toBe("prod-read");
    expect(policy.operations.read).toBe(true);
    expect(policy.operations.insert).toBe(false);
    expect(policy.operations.delete).toBe(false);
    // Tighter limits than the default read-only policy.
    expect(policy.limits.maxRows).toBe(500);
  });

  test("a dev workspace is seeded with the read-only default policy", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db, "ws-dev");
    const { agent } = createAgent(db, "dev-agent", [ws]);

    const row = db
      .prepare(`SELECT policy_json FROM agent_policies WHERE agent_id = ? AND workspace_id = ?`)
      .get(agent.id, ws) as { policy_json: string };
    const policy = JSON.parse(row.policy_json) as { environment: string; operations: Record<string, boolean> };

    expect(policy.environment).toBe("dev");
    expect(policy.operations.read).toBe(true);
    expect(policy.operations.insert).toBe(false);
  });
});
