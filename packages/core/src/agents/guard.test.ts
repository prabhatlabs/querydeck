import { describe, expect, test } from "bun:test";
import { DEFAULT_SQL_POLICY } from "@querydeck/types";
import { QueryDeckError } from "../errors.js";
import { LIMITS } from "../limits/service.js";
import { memoryDb, seedWorkspace } from "../testing/db.js";
import {
  HUMAN_ACTOR,
  assertDangerousAllowed,
  canBypassAgeWindow,
  dangerousAllowed,
  guardSql,
  resolveSqlGuard,
} from "./guard.js";
import { createAgent, revokeAgent } from "./identity.js";
import { setPolicy } from "./policy.js";
import { mintElevationGrant } from "./grants.js";
import { createAuditContext, runWithAuditContext } from "../db/audit-context.js";

const allowAll = { read: true, insert: true, update: true, delete: true, ddl: true };

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
    return undefined;
  } catch (err) {
    return err instanceof QueryDeckError ? err.code : "NON_QUERYDECK";
  }
}

function setup(boundWorkspaces: string[], policy = DEFAULT_SQL_POLICY) {
  const db = memoryDb();
  const ws1 = seedWorkspace(db, "ws-1");
  const ws2 = seedWorkspace(db, "ws-2");
  const { agent } = createAgent(db, `agent-${Math.random().toString(36).slice(2)}`, boundWorkspaces);
  for (const ws of boundWorkspaces) setPolicy(db, agent.id, ws, policy);
  const actor = { type: "agent" as const, id: agent.id };
  return { db, ws1, ws2, agent, actor };
}

describe("guardSql", () => {
  test("humans get global limits and bypass agent policy", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const limits = guardSql(db, HUMAN_ACTOR, ws, [{ op: "delete" }]);
    expect(limits.maxRows).toBe(LIMITS.MAX_ROWS);
    expect(limits.maxBytes).toBe(LIMITS.MAX_RESULT_BYTES);
  });

  test("unbound workspace is rejected", () => {
    const { db, ws2, actor } = setup(["ws-1"]);
    expect(codeOf(() => guardSql(db, actor, ws2, [{ op: "read" }]))).toBe("WORKSPACE_NOT_BOUND");
  });

  test("revoked agent is rejected", () => {
    const { db, ws1, actor, agent } = setup(["ws-1"]);
    revokeAgent(db, agent.id);
    expect(codeOf(() => guardSql(db, actor, ws1, [{ op: "read" }]))).toBe("AGENT_REVOKED");
  });

  test("default policy denies writes but allows reads", () => {
    const { db, ws1, actor } = setup(["ws-1"]);
    expect(codeOf(() => guardSql(db, actor, ws1, [{ op: "insert", schema: "public", table: "t" }]))).toBe(
      "POLICY_DENIED",
    );
    expect(guardSql(db, actor, ws1, [{ op: "read", schema: "public", table: "t" }]).maxRows).toBe(
      DEFAULT_SQL_POLICY.limits.maxRows,
    );
  });

  test("effective limits are min(global, policy)", () => {
    const { db, ws1, actor } = setup(["ws-1"], {
      operations: allowAll,
      limits: { maxRows: 10, maxBytes: 5_000_000, timeoutMs: 30_000, maxPageSize: 100 },
    } as never);
    const limits = guardSql(db, actor, ws1, [{ op: "read" }]);
    expect(limits.maxRows).toBe(10);
  });

  test("listing checks skip operation denial so deny-by-default agents can list permitted tables", () => {
    const deny = { read: false, insert: false, update: false, delete: false, ddl: false };
    const policy = {
      ...structuredClone(DEFAULT_SQL_POLICY),
      operations: deny,
      scopes: [
        { scope: "workspace", operations: deny },
        { scope: "table", schema: "public", table: "plans", operations: { ...deny, read: true } },
      ],
    } as never;
    const { db, ws1, actor } = setup(["ws-1"], policy);
    // Plain workspace read is denied...
    expect(codeOf(() => guardSql(db, actor, ws1, [{ op: "read" }]))).toBe("POLICY_DENIED");
    // ...but listing proceeds (per-row filters decide visibility).
    expect(() => guardSql(db, actor, ws1, [{ op: "read", listing: true }])).not.toThrow();
    expect(() => guardSql(db, actor, ws1, [{ op: "read", schema: "public", listing: true }])).not.toThrow();
    // Direct access still follows the scopes.
    expect(guardSql(db, actor, ws1, [{ op: "read", schema: "public", table: "plans" }]).maxRows).toBe(
      DEFAULT_SQL_POLICY.limits.maxRows,
    );
    expect(codeOf(() => guardSql(db, actor, ws1, [{ op: "read", schema: "public", table: "users" }]))).toBe(
      "POLICY_DENIED",
    );
    // Unbound workspaces are still rejected in listing mode.
    expect(codeOf(() => guardSql(db, actor, "ws-404", [{ op: "read", listing: true }]))).toBe("WORKSPACE_NOT_BOUND");
  });

  test("rate limit is enforced per agent", () => {
    const { db, ws1, actor } = setup(["ws-1"]);
    for (let i = 0; i < LIMITS.RATE_LIMIT_PER_MIN; i++) {
      guardSql(db, actor, ws1, [{ op: "read" }]);
    }
    expect(codeOf(() => guardSql(db, actor, ws1, [{ op: "read" }]))).toBe("RATE_LIMITED");
  });
});

describe("the policy is the only gate", () => {
  test("a binding is effective immediately — no approval step", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db, "ws-prod", "postgres");
    db.prepare(`UPDATE workspaces SET environment = 'prod' WHERE id = ?`).run(ws);
    const { agent } = createAgent(db, "prod-agent", [ws]);
    const actor = { type: "agent" as const, id: agent.id };

    // The agent reads the prod workspace right away.
    expect(codeOf(() => guardSql(db, actor, ws, [{ op: "read" }]))).toBeUndefined();
  });

  test("an elevation grant inside the envelope unlocks a denied operation", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const { agent } = createAgent(db, "elevated-agent", [ws]);
    const policy = structuredClone(DEFAULT_SQL_POLICY);
    policy.elevated = { enabled: true, ttlSeconds: 900, ops: ["delete"], scopes: [] };
    setPolicy(db, agent.id, ws, policy);
    const actor = { type: "agent" as const, id: agent.id };

    expect(codeOf(() => guardSql(db, actor, ws, [{ op: "delete", schema: "public", table: "t" }]))).toBe(
      "POLICY_DENIED",
    );

    mintElevationGrant(db, {
      agentId: agent.id,
      workspaceId: ws,
      engine: "postgres",
      ops: ["delete"],
    });

    expect(codeOf(() => guardSql(db, actor, ws, [{ op: "delete", schema: "public", table: "t" }]))).toBeUndefined();
  });

  test("narrowing the envelope revokes a live grant", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const { agent } = createAgent(db, "tightened-agent", [ws]);
    const policy = structuredClone(DEFAULT_SQL_POLICY);
    policy.elevated = { enabled: true, ttlSeconds: 900, ops: ["delete"], scopes: [] };
    setPolicy(db, agent.id, ws, policy);
    const actor = { type: "agent" as const, id: agent.id };

    mintElevationGrant(db, { agentId: agent.id, workspaceId: ws, engine: "postgres", ops: ["delete"] });
    expect(codeOf(() => guardSql(db, actor, ws, [{ op: "delete", schema: "public", table: "t" }]))).toBeUndefined();

    // The human tightens the policy — the live grant stops working.
    const tightened = structuredClone(DEFAULT_SQL_POLICY);
    tightened.elevated = { enabled: true, ttlSeconds: 900, ops: ["insert"], scopes: [] };
    setPolicy(db, agent.id, ws, tightened);

    expect(codeOf(() => guardSql(db, actor, ws, [{ op: "delete", schema: "public", table: "t" }]))).toBe(
      "POLICY_DENIED",
    );
  });

  test("object deny rules still apply to an elevated operation", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const { agent } = createAgent(db, "object-agent", [ws]);
    const policy = structuredClone(DEFAULT_SQL_POLICY);
    policy.elevated = { enabled: true, ttlSeconds: 900, ops: ["delete"], scopes: [] };
    policy.controls.objects.tablesDeny = ["secrets"];
    setPolicy(db, agent.id, ws, policy);
    const actor = { type: "agent" as const, id: agent.id };

    mintElevationGrant(db, { agentId: agent.id, workspaceId: ws, engine: "postgres", ops: ["delete"] });

    expect(codeOf(() => guardSql(db, actor, ws, [{ op: "delete", schema: "public", table: "secrets" }]))).toBe(
      "OBJECT_DENIED",
    );
  });
});

describe("dangerous tiers and age-window elevation", () => {
  test("dangerous tiers deny agents by default, exempt humans, and can be elevated with scope", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const { agent } = createAgent(db, "danger-agent", [ws]);
    const actor = { type: "agent" as const, id: agent.id };
    expect(() => assertDangerousAllowed(db, HUMAN_ACTOR, ws, "postgres", "fullScan")).not.toThrow();
    expect(codeOf(() => assertDangerousAllowed(db, actor, ws, "postgres", "fullScan"))).toBe(
      "DANGEROUS_READ_DENIED",
    );
    expect(dangerousAllowed(db, actor, ws, "postgres", "fullScan")).toBe(false);

    const policy = structuredClone(DEFAULT_SQL_POLICY);
    policy.elevated = {
      enabled: true,
      ttlSeconds: 900,
      ops: ["fullScan"],
      scopes: [{ schema: "public", table: "users" }],
    };
    setPolicy(db, agent.id, ws, policy);
    // No grant yet.
    expect(codeOf(() => assertDangerousAllowed(db, actor, ws, "postgres", "fullScan", { schema: "public", table: "users" }))).toBe(
      "DANGEROUS_READ_DENIED",
    );
    mintElevationGrant(db, {
      agentId: agent.id,
      workspaceId: ws,
      engine: "postgres",
      ops: ["fullScan"],
      scopes: [{ schema: "public", table: "users" }],
    });
    expect(
      dangerousAllowed(db, actor, ws, "postgres", "fullScan", { schema: "public", table: "users" }),
    ).toBe(true);
    expect(
      codeOf(() => assertDangerousAllowed(db, actor, ws, "postgres", "fullScan", { schema: "public", table: "orders" })),
    ).toBe("DANGEROUS_READ_DENIED");
    expect(() =>
      assertDangerousAllowed(db, actor, ws, "postgres", "fullScan", { schema: "public", table: "users" }),
    ).not.toThrow();
  });

  test("age window bypass requires an elevation grant covering op+scope", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const { agent } = createAgent(db, "age-agent", [ws]);
    const actor = { type: "agent" as const, id: agent.id };
    const policy = structuredClone(DEFAULT_SQL_POLICY);
    policy.controls.rows.maxAgeDays = 30;
    setPolicy(db, agent.id, ws, policy);
    const guard = resolveSqlGuard(db, actor, ws, [{ op: "read", schema: "public", table: "users" }]);
    expect(canBypassAgeWindow(guard, "read", { schema: "public", table: "users" })).toBe(false);

    const elevatedPolicy = structuredClone(policy);
    elevatedPolicy.elevated = { enabled: true, ttlSeconds: 900, ops: ["read"], scopes: [] };
    setPolicy(db, agent.id, ws, elevatedPolicy);
    mintElevationGrant(db, { agentId: agent.id, workspaceId: ws, engine: "postgres", ops: ["read"] });
    const guard2 = resolveSqlGuard(db, actor, ws, [{ op: "read", schema: "public", table: "users" }]);
    expect(canBypassAgeWindow(guard2, "read", { schema: "public", table: "users" })).toBe(true);
  });

  test("does not flag break-glass when an object rule blocks an elevated operation", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const { agent } = createAgent(db, "bg-agent", [ws]);
    const actor = { type: "agent" as const, id: agent.id };
    const policy = structuredClone(DEFAULT_SQL_POLICY);
    policy.operations.insert = false;
    policy.controls.objects.tablesDeny = ["users"];
    policy.elevated = { enabled: true, ttlSeconds: 900, ops: ["insert"], scopes: [] };
    setPolicy(db, agent.id, ws, policy);
    mintElevationGrant(db, { agentId: agent.id, workspaceId: ws, engine: "postgres", ops: ["insert"] });

    const blockedCtx = createAuditContext();
    expect(() =>
      runWithAuditContext(blockedCtx, () =>
        resolveSqlGuard(db, actor, ws, [{ op: "insert", schema: "public", table: "users" }]),
      ),
    ).toThrow();
    expect(blockedCtx.elevated).toBe(false);

    const allowedCtx = createAuditContext();
    expect(() =>
      runWithAuditContext(allowedCtx, () =>
        resolveSqlGuard(db, actor, ws, [{ op: "insert", schema: "public", table: "orders" }]),
      ),
    ).not.toThrow();
    expect(allowedCtx.elevated).toBe(true);
  });
});
