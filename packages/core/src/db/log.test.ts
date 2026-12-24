import { describe, expect, test } from "bun:test";
import { memoryDb } from "../testing/db.js";
import type { Db } from "./client.js";
import { listLog, logQuery, pruneExpiredData, pruneLogRows, purgeLog, verifyLogChain, withQueryLog } from "./log.js";
import { createCallAuditMarker, markElevated, runWithCallAuditMarker } from "./audit-context.js";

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

  test("filters by one or several operation prefixes, matching literally", () => {
    const db = memoryDb();
    seedLogs(db);
    expect(listLog(db, { operationPrefix: "mongo" }).map((r) => r.operation)).toEqual(["mongo/find"]);
    expect(listLog(db, { operationPrefix: ["sql", "startup"] }).map((r) => r.operation)).toEqual([
      "startup",
      "sql/query",
    ]);
    // LIKE wildcards in the prefix are escaped, not interpreted.
    expect(listLog(db, { operationPrefix: "%" })).toHaveLength(0);
    expect(listLog(db, { operationPrefix: "sql/query" })).toHaveLength(1);
    expect(listLog(db, { operationPrefix: "sql/querx" })).toHaveLength(0);
  });
});

describe("detail retention", () => {
  test("human operations keep the replay detail", async () => {
    const db = memoryDb();
    await withQueryLog(
      db,
      {
        actor: { type: "human", id: "local" },
        workspaceId: "ws-1",
        operation: "mongo:find ws.c {}",
        detail: { mode: "find", db: "ws", collection: "c", filter: { a: 1 } },
      },
      async () => "ok",
    );
    const row = listLog(db)[0]!;
    expect(JSON.parse(row.detail_json!)).toEqual({ mode: "find", db: "ws", collection: "c", filter: { a: 1 } });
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

describe("retention pruning and purge", () => {
  function daysAgo(days: number): string {
    return new Date(Date.now() - days * 86_400_000).toISOString();
  }

  /** Four rows aged 1, 10, 20 and 40 days (inserted oldest last, so cache tip is the 40d row). */
  function seedAged(db: Db) {
    for (const days of [1, 10, 20, 40]) {
      logQuery(db, {
        ts: daysAgo(days),
        actor_type: "human",
        actor_id: "local",
        operation: `${days}d`,
        policy_decision: "n/a",
        status: "success",
      });
    }
  }

  function operations(db: Db): string[] {
    return listLog(db, { limit: 500 }).map((row) => row.operation);
  }

  test("age-based pruning drops entries older than the window", () => {
    const db = memoryDb();
    seedAged(db);
    expect(pruneLogRows(db, { maxAgeDays: 14, maxRows: 100 })).toBe(2);
    expect(operations(db)).toEqual(["1d", "10d"]);
  });

  test("row cap applies even when age pruning is disabled (never mode)", () => {
    const db = memoryDb();
    seedAged(db);
    expect(pruneLogRows(db, { maxAgeDays: null, maxRows: 2 })).toBe(2);
    expect(operations(db)).toEqual(["1d", "10d"]);
  });

  test("purge all removes every entry", () => {
    const db = memoryDb();
    seedAged(db);
    expect(purgeLog(db, { scope: "all" })).toBe(4);
    expect(listLog(db)).toHaveLength(0);
  });

  test("purge older-than removes only entries past the day threshold", () => {
    const db = memoryDb();
    seedAged(db);
    expect(purgeLog(db, { scope: "older-than", days: 7 })).toBe(3);
    expect(operations(db)).toEqual(["1d"]);
  });

  test("purge older-than requires a day count", () => {
    const db = memoryDb();
    expect(() => purgeLog(db, { scope: "older-than" })).toThrow();
  });

  test("the hash chain continues from the newest surviving row after a purge", () => {
    const db = memoryDb();
    seedAged(db);
    purgeLog(db, { scope: "older-than", days: 7 });
    const survivor = listLog(db)[0]!;
    logQuery(db, {
      actor_type: "human",
      actor_id: "local",
      operation: "after-purge",
      policy_decision: "n/a",
      status: "success",
    });
    expect(listLog(db)[0]!.prev_hash).toBe(survivor.row_hash);
  });

  test("the hash chain restarts from genesis after deleting everything", () => {
    const db = memoryDb();
    seedAged(db);
    purgeLog(db, { scope: "all" });
    logQuery(db, {
      actor_type: "human",
      actor_id: "local",
      operation: "fresh",
      policy_decision: "n/a",
      status: "success",
    });
    expect(listLog(db)[0]!.prev_hash).toBe("genesis");
  });

  test("expired result pages and acknowledged alerts are cleaned by housekeeping", () => {
    const db = memoryDb();
    db.prepare(
      `INSERT INTO result_pages (query_id, seq, actor_id, workspace_id, payload_json, row_count, expires_at)
       VALUES ('q-expired', 0, 'local', 'ws-1', '[]', 0, ?), ('q-live', 0, 'local', 'ws-1', '[]', 0, ?)`,
    ).run(daysAgo(1), daysAgo(-1));
    db.prepare(
      `INSERT INTO policy_alerts (ts, kind, detail_json, acknowledged)
       VALUES (?, 'break_glass', '{}', 1), (?, 'break_glass', '{}', 0)`,
    ).run(daysAgo(40), daysAgo(40));
    pruneExpiredData(db);
    const pages = db.prepare(`SELECT query_id FROM result_pages`).all() as { query_id: string }[];
    const alerts = db.prepare(`SELECT acknowledged FROM policy_alerts`).all() as { acknowledged: number }[];
    expect(pages.map((p) => p.query_id)).toEqual(["q-live"]);
    expect(alerts).toHaveLength(1);
  });
});

describe("verifyLogChain", () => {
  test("verifies the full chain beyond 1000 rows and reports the first broken row", () => {
    const db = memoryDb();
    for (let i = 0; i < 1050; i++) {
      logQuery(db, {
        actor_type: "human",
        actor_id: "local",
        operation: `op-${i}`,
        policy_decision: "n/a",
        status: "success",
      });
    }
    expect(verifyLogChain(db)).toBeNull();
    expect(verifyLogChain(db, 500)).toBeNull();
    // Tamper with row 1030's content without updating its hash.
    const rows = db.prepare(`SELECT id FROM query_log ORDER BY id ASC LIMIT 1 OFFSET 1029`).all() as { id: number }[];
    const target = rows[0]!.id;
    db.prepare(`UPDATE query_log SET summary = 'tampered' WHERE id = ?`).run(target);
    expect(verifyLogChain(db)).toBe(target);
    expect(verifyLogChain(db, 1000)).toBeNull(); // first 1000 rows still valid
    expect(verifyLogChain(db, 1030)).toBe(target);
  });

  test("detects a broken prev_hash link", () => {
    const db = memoryDb();
    for (let i = 0; i < 5; i++) {
      logQuery(db, {
        actor_type: "human",
        actor_id: "local",
        operation: `row-${i}`,
        policy_decision: "n/a",
        status: "success",
      });
    }
    const row = db.prepare(`SELECT id FROM query_log ORDER BY id ASC LIMIT 1 OFFSET 2`).get() as { id: number };
    db.prepare(`UPDATE query_log SET prev_hash = 'broken' WHERE id = ?`).run(row.id);
    expect(verifyLogChain(db)).toBe(row.id);
  });
});

describe("call audit marker", () => {
  test("marks only the call chain that wrote a log row", async () => {
    const db = memoryDb();
    const markerA = createCallAuditMarker();
    const markerB = createCallAuditMarker();
    await Promise.all([
      runWithCallAuditMarker(markerA, async () => {
        await new Promise((r) => setTimeout(r, 10));
        logQuery(db, {
          actor_type: "agent",
          actor_id: "a",
          operation: "mcp:sql_query",
          policy_decision: "blocked",
          status: "blocked",
        });
      }),
      runWithCallAuditMarker(markerB, async () => {
        await new Promise((r) => setTimeout(r, 30));
      }),
    ]);
    expect(markerA.logged).toBe(true);
    expect(markerB.logged).toBe(false);
  });
});
