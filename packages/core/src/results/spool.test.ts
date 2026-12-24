import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "../errors.js";
import { memoryDb } from "../testing/db.js";
import { readSpoolPage, spoolRows } from "./spool.js";

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
    return undefined;
  } catch (err) {
    return err instanceof QueryDeckError ? err.code : "NON_QUERYDECK";
  }
}

describe("result spool isolation and caps", () => {
  test("pages are bound to actor AND workspace", () => {
    const db = memoryDb();
    const { queryId } = spoolRows(db, {
      actorId: "a1",
      workspaceId: "ws-1",
      rows: [{ id: 6 }, { id: 7 }],
    });
    const page = readSpoolPage(db, {
      queryId,
      actorId: "a1",
      workspaceId: "ws-1",
      maxRows: 10,
    });
    expect(page.rows).toEqual([{ id: 6 }, { id: 7 }]);
    expect(codeOf(() => readSpoolPage(db, { queryId, actorId: "a1", workspaceId: "ws-2", maxRows: 10 }))).toBe(
      "RESULT_PAGE_NOT_FOUND",
    );
    expect(codeOf(() => readSpoolPage(db, { queryId, actorId: "a2", workspaceId: "ws-1", maxRows: 10 }))).toBe(
      "RESULT_PAGE_NOT_FOUND",
    );
    // Foreign attempts must not delete the live page.
    expect(readSpoolPage(db, { queryId, actorId: "a1", workspaceId: "ws-1", maxRows: 10 }).total).toBe(2);
  });

  test("stores and returns the scopes that authorised the original query", () => {
    const db = memoryDb();
    const { queryId } = spoolRows(db, {
      actorId: "a1",
      workspaceId: "ws-1",
      rows: [{ id: 1 }],
      scopes: [{ schema: "public", table: "users" }],
    });
    const page = readSpoolPage(db, { queryId, actorId: "a1", workspaceId: "ws-1", maxRows: 10 });
    expect(page.scopes).toEqual([{ schema: "public", table: "users" }]);
  });

  test("resume clamps limit to maxRows/maxPageSize and enforces maxBytes", () => {
    const db = memoryDb();
    const { queryId } = spoolRows(db, {
      actorId: "a1",
      workspaceId: "ws-1",
      rows: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }],
    });
    const clamped = readSpoolPage(db, {
      queryId,
      actorId: "a1",
      workspaceId: "ws-1",
      limit: 100,
      maxRows: 3,
      maxPageSize: 2,
    });
    expect(clamped.rows).toHaveLength(2);
    expect(clamped.next_offset).toBe(2);
    expect(
      codeOf(() =>
        readSpoolPage(db, {
          queryId,
          actorId: "a1",
          workspaceId: "ws-1",
          limit: 2,
          maxRows: 10,
          maxBytes: 5,
        }),
      ),
    ).toBe("RESULT_TOO_LARGE");
  });

  test("spoolRows caps stored rows by RESULT_PAGE_MAX_ROWS and maxBytes", () => {
    const db = memoryDb();
    const big = Array.from({ length: 20 }, (_, i) => ({ id: i, text: "x".repeat(20) }));
    const { queryId, stored } = spoolRows(db, {
      actorId: "a1",
      workspaceId: "ws-1",
      rows: big,
      maxBytes: 80,
    });
    expect(stored).toBeGreaterThan(0);
    expect(stored).toBeLessThan(20);
    const page = readSpoolPage(db, { queryId, actorId: "a1", workspaceId: "ws-1", maxRows: 10 });
    expect(page.total).toBe(stored);
  });

  test("expired pages are cleaned only for the owning actor/workspace", () => {
    const db = memoryDb();
    db.prepare(
      `INSERT INTO result_pages (query_id, seq, actor_id, workspace_id, payload_json, row_count, expires_at)
       VALUES ('q-own', 0, 'a1', 'ws-1', '[]', 0, '2000-01-01T00:00:00.000Z'),
              ('q-foreign', 0, 'a2', 'ws-1', '[]', 0, '2000-01-01T00:00:00.000Z'),
              ('q-other-ws', 0, 'a1', 'ws-2', '[]', 0, '2000-01-01T00:00:00.000Z')`,
    ).run();
    expect(
      codeOf(() => readSpoolPage(db, { queryId: "q-own", actorId: "a1", workspaceId: "ws-1", maxRows: 5 })),
    ).toBe("RESULT_PAGE_EXPIRED");
    const remaining = db.prepare(`SELECT query_id FROM result_pages ORDER BY query_id`).all() as {
      query_id: string;
    }[];
    expect(remaining.map((r) => r.query_id)).toEqual(["q-foreign", "q-other-ws"]);
  });
});
