import { describe, expect, test } from "bun:test";
import { DEFAULT_SQL_POLICY } from "@querydeck/types";
import { QueryDeckError } from "../errors.js";
import { LIMITS } from "../limits/service.js";
import { memoryDb, seedWorkspace } from "../testing/db.js";
import { HUMAN_ACTOR, guardSql } from "./guard.js";
import { createAgent, revokeAgent } from "./identity.js";
import { setPolicy } from "./policy.js";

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
