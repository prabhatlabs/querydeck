import { describe, expect, test } from "bun:test";
import { DEFAULT_SQL_POLICY } from "@querydeck/types";
import { QueryDeckError } from "../errors.js";
import { memoryDb, seedWorkspace } from "../testing/db.js";
import {
  envelopeAllows,
  getActiveGrants,
  grantCovers,
  listGrants,
  mintElevationGrant,
  revokeGrant,
  MAX_ACTIVE_GRANTS_PER_AGENT,
} from "./grants.js";
import { setPolicy } from "./policy.js";

function seedAgent(db: ReturnType<typeof memoryDb>, id = "a1") {
  db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES (?, ?, ?)`).run(id, id, `hash-${id}`);
  db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES (?, ?)`).run(id, "ws-1");
  return id;
}

/** Policy with the elevated envelope open for the given ops. */
function policyWithEnvelope(ops: string[], scopes: { schema?: string; table?: string }[] = []) {
  const policy = structuredClone(DEFAULT_SQL_POLICY);
  policy.elevated = { enabled: true, ttlSeconds: 900, ops, scopes };
  return policy;
}

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
    return undefined;
  } catch (err) {
    return err instanceof QueryDeckError ? err.code : "NON_QUERYDECK";
  }
}

describe("elevation envelope", () => {
  test("a disabled envelope allows nothing", () => {
    expect(envelopeAllows({ enabled: false, ttlSeconds: 900, ops: ["delete"], scopes: [] }, "delete")).toBe(false);
  });

  test("only the listed operations may be elevated", () => {
    const envelope = { enabled: true, ttlSeconds: 900, ops: ["insert", "delete"], scopes: [] };
    expect(envelopeAllows(envelope, "insert")).toBe(true);
    expect(envelopeAllows(envelope, "delete")).toBe(true);
    expect(envelopeAllows(envelope, "update")).toBe(false);
    expect(envelopeAllows(envelope, "ddl")).toBe(false);
  });

  test("an empty scope list means the whole workspace", () => {
    const envelope = { enabled: true, ttlSeconds: 900, ops: ["delete"], scopes: [] };
    expect(envelopeAllows(envelope, "delete", { schema: "public", table: "users" })).toBe(true);
  });

  test("a scope list narrows the elevation to those objects", () => {
    const envelope = {
      enabled: true,
      ttlSeconds: 900,
      ops: ["delete"],
      scopes: [{ schema: "public", table: "users" }],
    };
    expect(envelopeAllows(envelope, "delete", { schema: "public", table: "users" })).toBe(true);
    expect(envelopeAllows(envelope, "delete", { schema: "public", table: "orders" })).toBe(false);
    expect(envelopeAllows(envelope, "delete", { schema: "private", table: "users" })).toBe(false);
  });
});

describe("minting elevation grants", () => {
  test("a grant inside the envelope is minted immediately, with no human decision", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const agent = seedAgent(db);
    setPolicy(db, agent, ws, policyWithEnvelope(["delete"]));

    const grant = mintElevationGrant(db, {
      agentId: agent,
      workspaceId: ws,
      engine: "postgres",
      ops: ["delete"],
      scopes: [{ schema: "public", table: "users" }],
    });
    expect(grant.id).toBeTruthy();
    expect(getActiveGrants(db, agent, ws)).toHaveLength(1);
    expect(grantCovers(getActiveGrants(db, agent, ws), "delete", { schema: "public", table: "users" })).toBe(true);
    expect(grantCovers(getActiveGrants(db, agent, ws), "delete", { schema: "public", table: "orders" })).toBe(false);
  });

  test("an operation outside the envelope is refused", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const agent = seedAgent(db);
    setPolicy(db, agent, ws, policyWithEnvelope(["insert"]));

    expect(
      codeOf(() => mintElevationGrant(db, { agentId: agent, workspaceId: ws, engine: "postgres", ops: ["delete"] })),
    ).toBe("ELEVATION_NOT_ALLOWED");
    expect(getActiveGrants(db, agent, ws)).toHaveLength(0);
  });

  test("a disabled envelope refuses every request", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const agent = seedAgent(db);
    const policy = structuredClone(DEFAULT_SQL_POLICY);
    policy.elevated = { enabled: false, ttlSeconds: 900, ops: [], scopes: [] };
    setPolicy(db, agent, ws, policy);

    expect(
      codeOf(() => mintElevationGrant(db, { agentId: agent, workspaceId: ws, engine: "postgres", ops: ["delete"] })),
    ).toBe("ELEVATION_DISABLED");
  });

  test("the grant lifetime is capped by the envelope", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const agent = seedAgent(db);
    const policy = policyWithEnvelope(["delete"]);
    policy.elevated.ttlSeconds = 60;
    setPolicy(db, agent, ws, policy);

    const grant = mintElevationGrant(db, {
      agentId: agent,
      workspaceId: ws,
      engine: "postgres",
      ops: ["delete"],
      ttlSeconds: 86_400,
    });
    const ttl = new Date(grant.expires_at).getTime() - Date.now();
    expect(ttl).toBeLessThanOrEqual(60_000);
    expect(ttl).toBeGreaterThan(0);
  });

  test("a revoked grant is no longer active", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const agent = seedAgent(db);
    setPolicy(db, agent, ws, policyWithEnvelope(["delete"]));
    const grant = mintElevationGrant(db, {
      agentId: agent,
      workspaceId: ws,
      engine: "postgres",
      ops: ["delete"],
    });

    expect(revokeGrant(db, grant.id)).toBe(true);
    expect(getActiveGrants(db, agent, ws)).toHaveLength(0);
    expect(revokeGrant(db, grant.id)).toBe(false);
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
    expect(listGrants(db, { agentId: agent, activeOnly: true })).toHaveLength(0);
  });

  test("re-requesting the same elevation reuses the live grant", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const agent = seedAgent(db);
    setPolicy(db, agent, ws, policyWithEnvelope(["delete"]));

    const first = mintElevationGrant(db, {
      agentId: agent,
      workspaceId: ws,
      engine: "postgres",
      ops: ["delete"],
    });
    const second = mintElevationGrant(db, {
      agentId: agent,
      workspaceId: ws,
      engine: "postgres",
      ops: ["delete"],
    });

    expect(second.id).toBe(first.id);
    expect(getActiveGrants(db, agent, ws)).toHaveLength(1);
  });

  test("active grants per agent are capped", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const agent = seedAgent(db);
    const ops = Array.from({ length: 12 }, (_, i) => `op${i}`);
    setPolicy(db, agent, ws, policyWithEnvelope(ops));

    for (let i = 0; i < MAX_ACTIVE_GRANTS_PER_AGENT; i++) {
      mintElevationGrant(db, { agentId: agent, workspaceId: ws, engine: "postgres", ops: [ops[i]!] });
    }
    expect(
      codeOf(() => mintElevationGrant(db, { agentId: agent, workspaceId: ws, engine: "postgres", ops: [ops[11]!] })),
    ).toBe("ELEVATION_TOO_MANY");
  });
});
