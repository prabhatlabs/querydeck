// Resume a truncated SQL result from the spool (v2). The query is NOT re-run; the
// caller's binding/policy is re-checked, the page must belong to the same actor AND
// workspace, and every page enforces the effective row/page/byte limits. Writes one
// audit log row through withQueryLog.
import {
  getAgentBinding,
  getAgentPublic,
  LIMITS,
  QueryDeckError,
  readSpoolPage,
  resolveSqlGuard,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor } from "@querydeck/types";

export async function resumeSqlResult(
  db: Db,
  actor: Actor,
  workspaceId: string,
  queryId: string,
  offset = 0,
  limit?: number,
): Promise<{ rows: unknown[]; total: number; offset: number; next_offset: number | null }> {
  return withQueryLog(
    db,
    {
      actor,
      workspaceId,
      operation: "sql:resume",
      target: queryId.slice(0, 200),
      queryId,
    },
    async () => {
      // Check identity/binding before touching the spool so cross-workspace
      // attempts fail with WORKSPACE_NOT_BOUND rather than page-not-found.
      if (actor.type === "agent") {
        const profile = getAgentPublic(db, actor.id);
        if (!profile || profile.revoked) {
          throw QueryDeckError.blocked("agent not found or revoked", "AGENT_REVOKED", 401);
        }
        if (!getAgentBinding(db, actor.id, workspaceId)) {
          throw QueryDeckError.blocked(
            `agent ${actor.id} is not bound to workspace ${workspaceId}`,
            "WORKSPACE_NOT_BOUND",
            403,
          );
        }
      }
      const page = readSpoolPage(db, {
        queryId,
        actorId: actor.id,
        workspaceId,
        offset,
        limit,
        maxRows: LIMITS.MAX_ROWS,
        maxPageSize: LIMITS.MAX_PAGE_SIZE,
        maxBytes: LIMITS.MAX_RESULT_BYTES,
      });
      // Re-check the current policy/grants against the exact scopes that produced
      // the spool, so resume works for scoped-read policies and tightening revokes it.
      const checks = page.scopes.length > 0
        ? page.scopes.map((s) => ({ op: "read" as const, ...s }))
        : [{ op: "read" as const }];
      const guard = resolveSqlGuard(db, actor, workspaceId, checks);
      return readSpoolPage(db, {
        queryId,
        actorId: actor.id,
        workspaceId,
        offset,
        limit,
        maxRows: guard.limits.maxRows,
        maxPageSize: guard.limits.maxPageSize,
        maxBytes: guard.limits.maxBytes,
      });
    },
    (res) => `${res.rows.length}/${res.total} rows`,
  );
}
