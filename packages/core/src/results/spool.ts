// Truncated-result spooling (v2). When a result exceeds the effective row cap the
// remainder is stored server-side under a query_id; resume never re-runs the query and
// re-checks the caller's identity. Pages expire automatically.
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.js";
import { LIMITS, resultBytes } from "../limits/service.js";
import { QueryDeckError } from "../errors.js";

export interface SpoolPage {
  rows: unknown[];
  total: number;
  offset: number;
  next_offset: number | null;
  /** Policy scopes that authorised the original query (empty = workspace-level). */
  scopes: Array<{ schema?: string; table?: string }>;
}

export function spoolRows(
  db: Db,
  input: {
    actorId: string;
    workspaceId: string;
    rows: unknown[];
    maxBytes?: number;
    scopes?: Array<{ schema?: string; table?: string }>;
  },
): { queryId: string; stored: number } {
  const queryId = randomUUID();
  let capped = input.rows.slice(0, LIMITS.RESULT_PAGE_MAX_ROWS);
  if (input.maxBytes !== undefined && capped.length > 0) {
    // Bound stored payload bytes too; keep whole rows only.
    while (capped.length > 1 && resultBytes(capped) > input.maxBytes) {
      capped = capped.slice(0, Math.max(1, Math.floor(capped.length / 2)));
    }
    if (resultBytes(capped) > input.maxBytes) capped = [];
  }
  if (capped.length === 0) return { queryId, stored: 0 };
  db.prepare(
    `INSERT INTO result_pages (query_id, seq, actor_id, workspace_id, payload_json, row_count, expires_at, scopes_json)
     VALUES (?, 0, ?, ?, ?, ?, ?, ?)`,
  ).run(
    queryId,
    input.actorId,
    input.workspaceId,
    JSON.stringify(capped),
    capped.length,
    new Date(Date.now() + LIMITS.RESULT_PAGE_TTL_MS).toISOString(),
    JSON.stringify(input.scopes ?? []),
  );
  return { queryId, stored: capped.length };
}

export function readSpoolPage(
  db: Db,
  input: {
    queryId: string;
    actorId: string;
    workspaceId: string;
    offset?: number;
    limit?: number;
    maxRows: number;
    maxPageSize?: number;
    maxBytes?: number;
  },
): SpoolPage {
  const now = new Date().toISOString();
  const row = db
    .prepare(
      `SELECT * FROM result_pages
        WHERE query_id = ? AND seq = 0 AND actor_id = ? AND workspace_id = ?`,
    )
    .get(input.queryId, input.actorId, input.workspaceId) as
    | { payload_json: string; expires_at: string; scopes_json?: string }
    | undefined;
  if (!row) {
    // Clean up only expired rows for this caller/workspace; never touch foreign or
    // live pages (and never reveal whether another actor/workspace owns the id).
    db.prepare(
      `DELETE FROM result_pages
        WHERE query_id = ? AND actor_id = ? AND workspace_id = ? AND expires_at < ?`,
    ).run(input.queryId, input.actorId, input.workspaceId, now);
    throw QueryDeckError.blocked("result page not found or unavailable", "RESULT_PAGE_NOT_FOUND", 404);
  }
  if (row.expires_at < now) {
    db.prepare(
      `DELETE FROM result_pages WHERE query_id = ? AND actor_id = ? AND workspace_id = ?`,
    ).run(input.queryId, input.actorId, input.workspaceId);
    throw QueryDeckError.blocked("result page expired — re-run the query", "RESULT_PAGE_EXPIRED", 410);
  }
  const all = JSON.parse(row.payload_json) as unknown[];
  const offset = Math.max(0, Math.floor(input.offset ?? 0));
  const effectiveMax = Math.min(
    Math.max(1, Math.floor(input.maxRows)),
    input.maxPageSize !== undefined ? Math.max(1, Math.floor(input.maxPageSize)) : LIMITS.RESULT_PAGE_MAX_ROWS,
    LIMITS.RESULT_PAGE_MAX_ROWS,
  );
  const limit = Math.min(Math.max(1, Math.floor(input.limit ?? effectiveMax)), effectiveMax);
  const rows = all.slice(offset, offset + limit);
  if (input.maxBytes !== undefined && resultBytes(rows) > input.maxBytes) {
    throw QueryDeckError.blocked(
      `result page exceeds ${input.maxBytes} bytes limit — request a smaller limit`,
      "RESULT_TOO_LARGE",
      413,
    );
  }
  const next = offset + rows.length < all.length ? offset + rows.length : null;
  let scopes: SpoolPage["scopes"] = [];
  if (row.scopes_json) {
    try {
      const parsed = JSON.parse(row.scopes_json) as unknown;
      if (Array.isArray(parsed)) {
        scopes = parsed.filter(
          (s): s is { schema?: string; table?: string } =>
            !!s && typeof s === "object" && !Array.isArray(s),
        );
      }
    } catch {
      scopes = [];
    }
  }
  return { rows, total: all.length, offset, next_offset: next, scopes };
}
