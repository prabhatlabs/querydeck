import { describe, expect, test } from "bun:test";
import { memoryDb, seedWorkspace } from "../testing/db.js";
import {
  consumeApproval,
  createApprovalRequest,
  decideApproval,
  getActiveGrants,
  grantCovers,
  hasWriteConfirmation,
} from "./approvals.js";

function seedAgent(db: ReturnType<typeof memoryDb>, id = "a1") {
  db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES (?, ?, ?)`).run(id, id, `hash-${id}`);
  return id;
}

describe("approvals + elevation grants", () => {
  test("pending requests grant nothing until approved", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const agent = seedAgent(db);
    const req = createApprovalRequest(db, {
      kind: "elevate",
      agentId: agent,
      workspaceId: ws,
      payload: { ops: ["delete"], scopes: [{ table: "users" }], ttlSeconds: 60 },
    });
    expect(getActiveGrants(db, agent, ws)).toHaveLength(0);
    decideApproval(db, req.id, "approved");
    const grants = getActiveGrants(db, agent, ws);
    expect(grants).toHaveLength(1);
    expect(grantCovers(grants, "delete", { table: "users" })).toBe(true);
    expect(grantCovers(grants, "delete", { table: "other" })).toBe(false);
    expect(grantCovers(grants, "insert", { table: "users" })).toBe(false);
  });

  test("expired grants are not active", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const agent = seedAgent(db);
    db.prepare(
      `INSERT INTO elevation_grants (id, agent_id, workspace_id, ops_json, scopes_json, expires_at)
       VALUES ('g1', ?, ?, '["delete"]', '[]', '2000-01-01T00:00:00.000Z')`,
    ).run(agent, ws);
    expect(getActiveGrants(db, agent, ws)).toHaveLength(0);
  });

  test("write confirmation is single-use and key-order independent", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const agent = seedAgent(db);
    const payload = { op: "update", where: { id: 1 }, set: { name: "x" } };
    const req = createApprovalRequest(db, { kind: "write_confirm", agentId: agent, workspaceId: ws, payload });
    decideApproval(db, req.id, "approved");
    const reordered = { set: { name: "x" }, op: "update", where: { id: 1 } };
    const match = hasWriteConfirmation(db, agent, ws, reordered);
    expect(match).not.toBeNull();
    consumeApproval(db, match!.id);
    expect(hasWriteConfirmation(db, agent, ws, payload)).toBeNull();
  });

  test("denied requests never create a grant", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const agent = seedAgent(db);
    const req = createApprovalRequest(db, {
      kind: "elevate",
      agentId: agent,
      workspaceId: ws,
      payload: { ops: ["delete"], scopes: [], ttlSeconds: 60 },
    });
    decideApproval(db, req.id, "denied");
    expect(getActiveGrants(db, agent, ws)).toHaveLength(0);
  });
});
