import { describe, expect, test } from "bun:test";
import { memoryDb } from "../testing/db.js";
import type { Db } from "./client.js";
import { listLog, logQuery, withQueryLog } from "./log.js";
import { markElevated } from "./audit-context.js";

function seedLogs(db: Db) {
  logQuery(db, {
    actor_type: "human",
    actor_id: "local",
    workspace_id: "ws-1",
    operation: "sql/query",
    policy_decision: "allowed",
    status: "success",
    summary: "ok",
  });
  logQuery(db, {
    actor_type: "agent",
    actor_id: "agent-1",
    workspace_id: "ws-2",
    operation: "mongo/find",
    policy_decision: "blocked",
    status: "blocked",
    summary: "denied",
  });
  logQuery(db, {
    actor_type: "system",
    actor_id: "startup",
    workspace_id: null,
    operation: "startup",
    policy_decision: "n/a",
    status: "failure",
    summary: "crashed",
  });
}

describe("listLog filters", () => {
  test("returns every row when no filter is set", () => {
    const db = memoryDb();
    seedLogs(db);
    expect(listLog(db)).toHaveLength(3);
  });

  test("filters by status, policy, actor and workspace", () => {
    const db = memoryDb();
    seedLogs(db);
    expect(listLog(db, { status: "blocked" }).map((r) => r.operation)).toEqual(["mongo/find"]);
    expect(listLog(db, { policy: "n/a" }).map((r) => r.operation)).toEqual(["startup"]);
    expect(listLog(db, { actor: "agent-1" }).map((r) => r.operation)).toEqual(["mongo/find"]);
    expect(listLog(db, { workspace: "ws-2" }).map((r) => r.actor_id)).toEqual(["agent-1"]);
  });

  test("combines filters", () => {
    const db = memoryDb();
    seedLogs(db);
    expect(listLog(db, { status: "blocked", policy: "blocked", workspace: "ws-2" })).toHaveLength(1);
    expect(listLog(db, { status: "blocked", actor: "local" })).toHaveLength(0);
    expect(listLog(db, { actor: "local" }).map((r) => r.operation)).toEqual(["sql/query"]);
  });

  test("clamps the row limit", () => {
    const db = memoryDb();
    seedLogs(db);
    expect(listLog(db, { limit: 1 })).toHaveLength(1);
    expect(listLog(db, { limit: 5000 }).length).toBeLessThanOrEqual(500);
  });
});

describe("break-glass tagging", () => {
  test("an operation the guard marked as elevated is logged as break-glass", async () => {
    const db = memoryDb();
    await withQueryLog(
      db,
      { actor: { type: "agent", id: "agent-1" }, workspaceId: "ws-1", operation: "sql:delete public.t" },
      async () => {
        // The guard runs inside the operation and marks the context.
        markElevated();
        return "done";
      },
    );

    const rows = listLog(db, { actor: "agent-1" });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.break_glass).toBe(1);
  });

  test("an ordinary operation is not tagged as break-glass", async () => {
    const db = memoryDb();
    await withQueryLog(
      db,
      { actor: { type: "agent", id: "agent-1" }, workspaceId: "ws-1", operation: "sql:read public.t" },
      async () => "done",
    );

    expect(listLog(db, { actor: "agent-1" })[0]!.break_glass).toBe(0);
  });

  test("a blocked operation is still logged exactly once", async () => {
    const db = memoryDb();
    await withQueryLog(
      db,
      { actor: { type: "agent", id: "agent-1" }, workspaceId: "ws-1", operation: "sql:delete public.t" },
      async () => {
        throw new Error("denied");
      },
    ).catch(() => undefined);

    const rows = listLog(db, { actor: "agent-1" });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("failure");
  });
});
