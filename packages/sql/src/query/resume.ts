// Resume a truncated SQL result from the spool (v2). The query is NOT re-run; the
// caller's binding/policy is re-checked and the stored page must belong to them.
import { readSpoolPage, resolveSqlGuard, type Db } from "@querydeck/core";
import type { Actor } from "@querydeck/types";

export function resumeSqlResult(
  db: Db,
  actor: Actor,
  workspaceId: string,
  queryId: string,
  offset = 0,
  limit?: number,
): { rows: unknown[]; total: number; offset: number; next_offset: number | null } {
  const guard = resolveSqlGuard(db, actor, workspaceId, [{ op: "read" }]);
  return readSpoolPage(db, {
    queryId,
    actorId: actor.id,
    offset,
    limit,
    maxRows: guard.limits.maxRows,
  });
}
