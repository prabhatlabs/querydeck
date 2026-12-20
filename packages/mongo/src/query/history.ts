// Editor query history backed by the unified log: recent find/aggregate operations
// for one workspace, with the replay payload stored at execution time.
import { listLog, type Db } from "@querydeck/core";
import type { MongoHistoryEntry } from "@querydeck/types";

/**
 * Newest-first find/aggregate entries for a workspace. Entries whose text was not
 * retained (hash/redact retention) have no payload and are skipped.
 */
export function listMongoHistory(db: Db, workspaceId: string, limit = 50): MongoHistoryEntry[] {
  const rows = listLog(db, {
    workspace: workspaceId,
    operationPrefix: ["mongo:find", "mongo:aggregate"],
    limit,
  });
  const entries: MongoHistoryEntry[] = [];
  for (const row of rows) {
    if (!row.detail_json) continue;
    try {
      const detail: unknown = JSON.parse(row.detail_json);
      if (typeof detail !== "object" || detail === null || Array.isArray(detail)) continue;
      entries.push({
        id: row.id,
        ts: row.ts,
        duration_ms: row.duration_ms,
        status: row.status,
        detail: detail as Record<string, unknown>,
      });
    } catch {
      // A malformed payload must not break the whole history list.
    }
  }
  return entries;
}
