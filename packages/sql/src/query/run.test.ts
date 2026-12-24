import { describe, expect, test } from "bun:test";
import type { PgClient } from "../connection/client.js";
import { runGuardedSql } from "./run.js";

function mockClient(count: number, calls: string[]): PgClient {
  const tx = {
    unsafe: async (sql: string) => {
      calls.push(sql.trim());
      if (sql.includes("COUNT(*)")) return [{ c: count }];
      return [{ id: 1 }];
    },
  };
  return {
    begin: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PgClient;
}

describe("runGuardedSql", () => {
  test("rejects before mutation when the preflight count exceeds the cap", async () => {
    const calls: string[] = [];
    const client = mockClient(3, calls);
    await expect(
      runGuardedSql(
        client,
        1000,
        { sql: "SELECT COUNT(*)::int AS c FROM t WHERE x = 1", params: [] },
        2,
        { sql: "UPDATE t SET y = 1 WHERE x = 1", params: [] },
      ),
    ).rejects.toMatchObject({ code: "WRITE_CAP_EXCEEDED" });
    expect(calls.some((c) => c.includes("UPDATE t"))).toBe(false);
  });

  test("executes the mutation inside the same transaction when within the cap", async () => {
    const calls: string[] = [];
    const client = mockClient(2, calls);
    const rows = await runGuardedSql(
      client,
      1000,
      { sql: "SELECT COUNT(*)::int AS c FROM t", params: [] },
      2,
      { sql: "UPDATE t SET y = 1", params: [] },
    );
    expect(rows).toEqual([{ id: 1 }]);
    expect(calls.some((c) => c.includes("UPDATE t"))).toBe(true);
  });
});
