// Truncated-result spooling (v2). When a result exceeds the effective row cap the
// remainder is stored server-side under a query_id; resume never re-runs the query and
// re-checks the caller's identity. Pages expire automatically.
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.js";
import { LIMITS } from "../limits/service.js";
import { QueryDeckError } from "../errors.js";

export interface SpoolPage {
  rows: unknown[];
  total: number;
  offset: number;
  next_offset: number | null;
}

export function spoolRows(
  db: Db,
  input: { actorId: string; workspaceId: string; rows: unknown[] },
): { queryId: string; stored: number } {
  const queryId = randomUUID();
  const capped = input.rows.slice(0, LIMITS.RESULT_PAGE_MAX_ROWS);
  if (capped.length === 0) return { queryId, stored: 0 };
  db.prepare(
    `INSERT INTO result_pages (query_id, seq, actor_id, workspace_id, payload_json, row_count, expires_at)
     VALUES (?, 0, ?, ?, ?, ?, ?)`,
  ).run(
    queryId,
    input.actorId,
    input.workspaceId,
    JSON.stringify(capped),
    capped.length,
    new Date(Date.now() + LIMITS.RESULT_PAGE_TTL_MS).toISOString(),
  );
  return { queryId, stored: capped.length };
}

export function readSpoolPage(
  db: Db,
  input: { queryId: string; actorId: string; offset?: number; limit?: number; maxRows: number },
): SpoolPage {
  const row = db
    .prepare(`SELECT * FROM result_pages WHERE query_id = ? AND seq = 0 AND actor_id = ?`)
    .get(input.queryId, input.actorId) as { payload_json: string; expires_at: string } | undefined;
  if (!row) {
    throw QueryDeckError.blocked("result page not found or belongs to another actor", "RESULT_PAGE_NOT_FOUND", 404);
  }
  if (row.expires_at < new Date().toISOString()) {
    db.prepare(`DELETE FROM result_pages WHERE query_id = ?`).run(input.queryId);
    throw QueryDeckError.blocked("result page expired — re-run the query", "RESULT_PAGE_EXPIRED", 410);
  }
  const all = JSON.parse(row.payload_json) as unknown[];
  const offset = Math.max(0, Math.floor(input.offset ?? 0));
  const limit = Math.min(Math.max(1, Math.floor(input.limit ?? input.maxRows)), LIMITS.RESULT_PAGE_MAX_ROWS);
  const rows = all.slice(offset, offset + limit);
  const next = offset + rows.length < all.length ? offset + rows.length : null;
  return { rows, total: all.length, offset, next_offset: next };
}
