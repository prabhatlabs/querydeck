import { describe, expect, test } from "bun:test";
import { DEFAULT_MONGO_POLICY, DEFAULT_SQL_POLICY } from "@querydeck/types";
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
    const validOps = ["read", "insert", "update", "delete", "ddl", "export", "fullScan", "crossCollection"];
    const scopes = Array.from({ length: MAX_ACTIVE_GRANTS_PER_AGENT + 2 }, (_, i) => ({
      schema: "public",
      table: `t${i}`,
    }));
    setPolicy(db, agent, ws, policyWithEnvelope(validOps, scopes));

    for (let i = 0; i < MAX_ACTIVE_GRANTS_PER_AGENT; i++) {
      mintElevationGrant(db, {
        agentId: agent,
        workspaceId: ws,
        engine: "postgres",
        ops: ["delete"],
        scopes: [scopes[i]!],
      });
    }
    expect(
      codeOf(() =>
        mintElevationGrant(db, {
          agentId: agent,
          workspaceId: ws,
          engine: "postgres",
          ops: ["delete"],
          scopes: [scopes[MAX_ACTIVE_GRANTS_PER_AGENT]!],
        }),
      ),
    ).toBe("ELEVATION_TOO_MANY");
  });
});

describe("elevation scope/ops validation", () => {
  test("a scoped envelope rejects an unscoped grant request", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const agent = seedAgent(db);
    setPolicy(db, agent, ws, policyWithEnvelope(["delete"], [{ schema: "public", table: "users" }]));
    expect(
      codeOf(() =>
        mintElevationGrant(db, {
          agentId: agent,
          workspaceId: ws,
          engine: "postgres",
          ops: ["delete"],
        }),
      ),
    ).toBe("ELEVATION_SCOPE_DENIED");
    expect(
      codeOf(() =>
        mintElevationGrant(db, {
          agentId: agent,
          workspaceId: ws,
          engine: "postgres",
          ops: ["delete"],
          scopes: [{ schema: "public", table: "orders" }],
        }),
      ),
    ).toBe("ELEVATION_SCOPE_DENIED");
    const grant = mintElevationGrant(db, {
      agentId: agent,
      workspaceId: ws,
      engine: "postgres",
      ops: ["delete"],
      scopes: [{ schema: "public", table: "users" }],
    });
    expect(grant.id).toBeTruthy();
  });

  test("requests validate ops and engine-specific scopes", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const agent = seedAgent(db);
    setPolicy(db, agent, ws, policyWithEnvelope(["delete", "insert", "export"]));
    const base = { agentId: agent, workspaceId: ws, engine: "postgres" as const };
    expect(codeOf(() => mintElevationGrant(db, { ...base, ops: [] }))).toBe("ELEVATION_INVALID");
    expect(codeOf(() => mintElevationGrant(db, { ...base, ops: ["delete", "delete"] }))).toBe("ELEVATION_INVALID");
    expect(codeOf(() => mintElevationGrant(db, { ...base, ops: ["op0"] }))).toBe("ELEVATION_INVALID");
    expect(codeOf(() => mintElevationGrant(db, { ...base, ops: ["delete"], scopes: [{}] }))).toBe(
      "ELEVATION_SCOPE_INVALID",
    );
    expect(
      codeOf(() =>
        mintElevationGrant(db, { ...base, ops: ["delete"], scopes: [{ db: "app", collection: "users" }] }),
      ),
    ).toBe("ELEVATION_SCOPE_INVALID");
    expect(
      codeOf(() =>
        mintElevationGrant(db, {
          ...base,
          ops: ["delete"],
          scopes: [{ schema: "public", table: "" }],
        }),
      ),
    ).toBe("ELEVATION_SCOPE_INVALID");
    expect(
      codeOf(() =>
        mintElevationGrant(db, {
          ...base,
          ops: ["delete"],
          scopes: [{ schema: "public", table: "users", db: "x" }],
        }),
      ),
    ).toBe("ELEVATION_SCOPE_INVALID");
  });

  test("Mongo scopes validate db/collection and are covered by the envelope", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db, "mws", "mongodb");
    db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES ('m1', 'm1', 'hm1')`).run();
    db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES ('m1', 'mws')`).run();
    const mongoPolicy = structuredClone(DEFAULT_MONGO_POLICY);
    mongoPolicy.elevated = {
      enabled: true,
      ttlSeconds: 900,
      ops: ["count"],
      scopes: [{ db: "app", collection: "users" }],
    };
    setPolicy(db, "m1", ws, mongoPolicy);
    const grant = mintElevationGrant(db, {
      agentId: "m1",
      workspaceId: ws,
      engine: "mongodb",
      ops: ["count"],
      scopes: [{ db: "app", collection: "users" }],
    });
    expect(grant.id).toBeTruthy();
    expect(grantCovers(getActiveGrants(db, "m1", ws), "count", { db: "app", collection: "users" })).toBe(true);
    expect(grantCovers(getActiveGrants(db, "m1", ws), "count", { db: "app", collection: "other" })).toBe(false);
    expect(
      codeOf(() =>
        mintElevationGrant(db, {
          agentId: "m1",
          workspaceId: ws,
          engine: "mongodb",
          ops: ["count"],
          scopes: [{ schema: "public", table: "users" }],
        }),
      ),
    ).toBe("ELEVATION_SCOPE_INVALID");
  });

  test("unscoped grants do not cover scoped dangerous tiers and envelope scope is rechecked", () => {
    const envelope = {
      enabled: true,
      ttlSeconds: 900,
      ops: ["export", "fullScan"],
      scopes: [{ schema: "public", table: "users" }],
    };
    expect(envelopeAllows(envelope, "export", { schema: "public", table: "users" })).toBe(true);
    expect(envelopeAllows(envelope, "export", { schema: "public", table: "orders" })).toBe(false);
    expect(envelopeAllows(envelope, "export")).toBe(false);
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const agent = seedAgent(db);
    setPolicy(db, agent, ws, policyWithEnvelope(["export"], [{ schema: "public", table: "users" }]));
    mintElevationGrant(db, {
      agentId: agent,
      workspaceId: ws,
      engine: "postgres",
      ops: ["export"],
      scopes: [{ schema: "public", table: "users" }],
    });
    const grants = getActiveGrants(db, agent, ws);
    expect(grantCovers(grants, "export", { schema: "public", table: "users" })).toBe(true);
    expect(grantCovers(grants, "export", { schema: "public", table: "orders" })).toBe(false);
    expect(grantCovers(grants, "export")).toBe(false);
  });
});
