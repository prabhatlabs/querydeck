// EXPLAIN through the shared pipeline: policy-gated, timed, capped, logged.
// EXPLAIN ANALYZE EXECUTES the inner statement — agents are blocked from it entirely;
// humans get the warning (spec §7.1).
import {
  QueryDeckError,
  assertResultBytes,
  bindingTargetFor,
  dangerousAllowed,
  markElevated,
  resolveSqlGuard,
  resolveWorkspaceForEngine,
  resultBytes,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, ExplainResult } from "@querydeck/types";
import { classifySql, opOf } from "../parser/engine.js";
import { enforceSqlPolicy } from "../parser/guard.js";
import { resolveSqlLineage } from "../parser/lineage.js";
import { maskSqlRows } from "./mask.js";
import { isSqlIntrospection } from "./policy-checks.js";
import { getClientForWorkspace } from "../connection/pool.js";
import { consumeCanceled } from "./cancel.js";
import { runSql } from "./run.js";
import { sessionFromPolicy } from "./session.js";

export async function explainQuery(
  db: Db,
  actor: Actor,
  workspaceId: string,
  sql: string,
  requestId?: string,
): Promise<ExplainResult> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `sql:explain ${sql.slice(0, 500)}` },
    async () => {
      const c = classifySql(sql);
      if (actor.type === "agent" && (c.writes || c.explainAnalyze)) {
        throw QueryDeckError.blocked(
          "EXPLAIN ANALYZE / write statements are not allowed for agents",
          "AGENT_EXPLAIN_BLOCKED",
          403,
        );
      }
      const op = opOf(c.types);
      const checks = c.scopes.length > 0 ? c.scopes.map((s) => ({ op, schema: s.schema, table: s.table })) : [{ op }];
      const guard = resolveSqlGuard(db, actor, workspaceId, checks);
      if (actor.type === "agent") {
        enforceSqlPolicy(guard.policy, c, sql);
        if (isSqlIntrospection(c) && guard.policy.controls.objects.systemDeny) {
          const scope = c.scopes[0];
          if (!dangerousAllowed(db, actor, workspaceId, "postgres", "fullScan", scope)) {
            throw QueryDeckError.blocked(
              "server introspection (SHOW / current_user / version / current_setting / file functions) is not allowed for agents",
              "INTROSPECTION_DENIED",
              403,
            );
          }
          if (!guard.policy.controls.dangerous.fullScan) markElevated();
        }
      }
      // Resolve (and decrypt) only AFTER binding+policy pass.
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(
        db,
        workspaceId,
        "postgres",
        bindingTargetFor(db, actor, workspaceId),
      );
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      // A user-written EXPLAIN keeps its own format; QueryDeck's own EXPLAIN asks for
      // JSON so the UI can render a plan tree instead of text rows.
      const explainSql = c.isExplain ? sql : `EXPLAIN (FORMAT JSON) ${sql}`;
      const session = actor.type === "agent" ? sessionFromPolicy(guard.policy) : undefined;
      let rows: Awaited<ReturnType<typeof runSql>>;
      try {
        rows = await runSql(
          client,
          guard.limits.timeoutMs,
          explainSql,
          undefined,
          session,
          requestId,
          actor.type === "agent",
        );
      } catch (err) {
        if (requestId && consumeCanceled(requestId)) {
          throw new QueryDeckError("query canceled by user", "QUERY_CANCELED", 499);
        }
        throw err;
      }
      if (requestId) void consumeCanceled(requestId);
      const capped = rows.slice(0, guard.limits.maxRows);
      const visible =
        actor.type === "agent"
          ? maskSqlRows(
              capped as Record<string, unknown>[],
              guard.policy.controls.fields,
              "explain",
              resolveSqlLineage(c.ast),
              guard.policy.controls.rows.piiClasses,
            )
          : capped;
      assertResultBytes(resultBytes(visible), guard.limits.maxBytes);
      return {
        warning: c.explainAnalyze ? "EXPLAIN ANALYZE executes the query" : "EXPLAIN plan",
        analyze_executes: c.explainAnalyze,
        rows: visible,
      };
    },
    (res) => res.warning,
  );
}
