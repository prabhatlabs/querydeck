import { describe, expect, test } from "bun:test";
import { logQuery, setLogRetention, listLog, LOG_NEVER_MAX_ROWS } from "@querydeck/core";
import { memoryDb } from "../../../packages/core/src/testing/db.js";
import { runRetentionSweep } from "./retention.js";

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function seedOldRow(db: ReturnType<typeof memoryDb>, days: number, operation: string) {
  logQuery(db, {
    ts: daysAgo(days),
    actor_type: "human",
    actor_id: "local",
    operation,
    policy_decision: "n/a",
    status: "success",
  });
}

describe("runRetentionSweep", () => {
  test("default 14-day retention removes rows older than 14 days", () => {
    const db = memoryDb();
    seedOldRow(db, 1, "recent");
    seedOldRow(db, 20, "old");
    expect(runRetentionSweep(db)).toBe(1);
    expect(listLog(db).map((r) => r.operation)).toEqual(["recent"]);
  });

  test("never skips age pruning but still caps total rows at the never-mode limit", () => {
    const db = memoryDb();
    setLogRetention(db, "never");
    seedOldRow(db, 400, "ancient");
    expect(runRetentionSweep(db)).toBe(0);
    expect(listLog(db).map((r) => r.operation)).toEqual(["ancient"]);

    db.exec("BEGIN");
    const insert = db.prepare(
      `INSERT INTO query_log (ts, actor_type, actor_id, operation, policy_decision, status)
       VALUES (?, 'human', 'local', ?, 'n/a', 'success')`,
    );
    for (let i = 0; i < LOG_NEVER_MAX_ROWS; i++) insert.run(daysAgo(1), `bulk-${i}`);
    db.exec("COMMIT");
    expect(runRetentionSweep(db)).toBe(1);
    // Oldest row (the 400-day-old entry) is beyond the cap and dropped.
    const kept = listLog(db, { limit: 500 }).map((r) => r.operation);
    expect(kept).not.toContain("ancient");
  });
});
