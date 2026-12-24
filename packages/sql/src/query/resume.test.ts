import { describe, expect, test } from "bun:test";
import { createAgent, listLog, setPolicy, spoolRows } from "@querydeck/core";
import { DEFAULT_SQL_POLICY } from "@querydeck/types";
import { memoryDb, seedWorkspace } from "../../../core/src/testing/db.js";
import { resumeSqlResult } from "./resume.js";

describe("SQL resume service", () => {
  test("resumes pages and logs exactly one audit row", async () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const { queryId } = spoolRows(db, {
      actorId: "local",
      workspaceId: ws,
      rows: [{ id: 6 }, { id: 7 }],
    });
    const page = await resumeSqlResult(db, { type: "human", id: "local" }, ws, queryId, 0, 1);
    expect(page.rows).toEqual([{ id: 6 }]);
    expect(page.next_offset).toBe(1);
    const logs = listLog(db, { actor: "local" });
    expect(logs).toHaveLength(1);
    expect(logs[0]!.operation).toContain("sql:resume");
    expect(logs[0]!.status).toBe("success");
  });

  test("cross-workspace resume is blocked and logged; per-page policy limits apply", async () => {
    const db = memoryDb();
    const ws = seedWorkspace(db, "ws-1");
    const ws2 = seedWorkspace(db, "ws-2");
    const { agent } = createAgent(db, "resume-agent", [ws]);
    const policy = structuredClone(DEFAULT_SQL_POLICY);
    policy.limits = { maxRows: 2, maxBytes: 100_000, timeoutMs: 30_000, maxPageSize: 10 };
    setPolicy(db, agent.id, ws, policy);
    const actor = { type: "agent" as const, id: agent.id };
    const { queryId } = spoolRows(db, {
      actorId: agent.id,
      workspaceId: ws,
      rows: [{ id: 1 }, { id: 2 }, { id: 3 }],
    });

    await expect(resumeSqlResult(db, actor, ws2, queryId)).rejects.toMatchObject({
      code: "WORKSPACE_NOT_BOUND",
    });
    const blockedLogs = listLog(db, { actor: agent.id });
    expect(blockedLogs).toHaveLength(1);
    expect(blockedLogs[0]!.status).toBe("blocked");
    expect(blockedLogs[0]!.operation).toContain("sql:resume");

    // Requested limit 100 is clamped to effective maxRows (2).
    const page = await resumeSqlResult(db, actor, ws, queryId, 0, 100);
    expect(page.rows).toEqual([{ id: 1 }, { id: 2 }]);
    expect(page.next_offset).toBe(2);
    const logs = listLog(db, { actor: agent.id });
    expect(logs).toHaveLength(2);
    expect(logs[0]!.status).toBe("success");

    // Byte cap on resume.
    const smallPolicy = structuredClone(policy);
    smallPolicy.limits.maxBytes = 5;
    setPolicy(db, agent.id, ws, smallPolicy);
    await expect(resumeSqlResult(db, actor, ws, queryId, 0, 1)).rejects.toMatchObject({
      code: "RESULT_TOO_LARGE",
    });
    const logsAfter = listLog(db, { actor: agent.id });
    expect(logsAfter).toHaveLength(3);
    expect(logsAfter[0]!.status).toBe("blocked");
  });

  test("resume works for table-scoped read policies and stops after tightening", async () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    const { agent } = createAgent(db, "scoped-resume", [ws]);
    const actor = { type: "agent" as const, id: agent.id };
    const policy = structuredClone(DEFAULT_SQL_POLICY);
    policy.operations.read = false;
    policy.scopes = [
      {
        scope: "table",
        schema: "public",
        table: "users",
        operations: { read: true, insert: false, update: false, delete: false, ddl: false },
      },
    ];
    setPolicy(db, agent.id, ws, policy);
    const { queryId } = spoolRows(db, {
      actorId: agent.id,
      workspaceId: ws,
      rows: [{ id: 1 }, { id: 2 }],
      scopes: [{ schema: "public", table: "users" }],
    });
    const page = await resumeSqlResult(db, actor, ws, queryId, 0, 1);
    expect(page.rows).toEqual([{ id: 1 }]);

    policy.scopes![0]!.operations.read = false;
    setPolicy(db, agent.id, ws, policy);
    await expect(resumeSqlResult(db, actor, ws, queryId, 1, 1)).rejects.toMatchObject({
      code: "POLICY_DENIED",
    });
  });
});
