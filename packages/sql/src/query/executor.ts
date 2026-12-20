// SQL execution through the shared pipeline (spec §7.2, §9.4): resolve workspace →
// classify (fail-closed allowlist) → agent raw-write block → policy gate (ALL
// referenced tables) → v2 statement/object/field/row controls → plan budget → execute
// with server-side timeout → caps + masking + spool → ONE audit log entry.
// REST and MCP call this same function.
import { randomUUID } from "node:crypto";
import {
  QueryDeckError,
  assertResultBytes,
  bindingTargetFor,
  maskRows,
  resolveSqlGuard,
  resolveWorkspaceForEngine,
  resultBytes,
  spoolRows,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, QueryResult } from "@querydeck/types";
import { classifySql, opOf } from "../parser/engine.js";
import { enforceSqlPolicy, injectLimit, injectRowFilters } from "../parser/guard.js";
import { getClientForWorkspace } from "../connection/pool.js";
import { consumeCanceled } from "./cancel.js";
import { runSql } from "./run.js";
import { sessionFromPolicy } from "./session.js";
import { enforcePlanPolicy } from "./plan.js";

export async function executeQuery(
  db: Db,
  actor: Actor,
  workspaceId: string,
  sql: string,
  params?: unknown[],
  requestId?: string,
): Promise<QueryResult> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `sql:query ${sql.slice(0, 500)}` },
    async () => {
      const c = classifySql(sql);
      if (actor.type === "agent" && c.writes) {
        throw QueryDeckError.blocked(
          "raw SQL writes are not allowed for agents — use the structured sql_insert_record / sql_update_record / sql_delete_record tools (policy-gated)",
          "AGENT_WRITE_BLOCKED",
          403,
        );
      }
      const op = opOf(c.types);
      const checks = c.scopes.length > 0 ? c.scopes.map((s) => ({ op, schema: s.schema, table: s.table })) : [{ op }];
      const guard = resolveSqlGuard(db, actor, workspaceId, checks);
      const { limits, policy } = guard;

      let executedSql = sql;
      if (actor.type === "agent") {
        enforceSqlPolicy(policy, c, sql);
        const rowFilters = [...policy.controls.rows.mandatoryFilters, ...policy.controls.rows.defaultFilters];
        const canWrap = c.inspection.hasSelect && !c.writes && !c.isExplain;
        if (rowFilters.length > 0) {
          if (!canWrap) {
            throw QueryDeckError.blocked(
              "this policy requires row filters — use a structured read or a single SELECT without locking/DML",
              "ROW_FILTER_REQUIRED",
              403,
            );
          }
          executedSql = injectRowFilters(sql, rowFilters, limits.maxRows + 1);
        } else if (policy.controls.results.autoInjectLimit && canWrap) {
          executedSql = injectLimit(sql, limits.maxRows + 1);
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
      if (actor.type === "agent") {
        await enforcePlanPolicy(client, executedSql, policy, limits.timeoutMs, params);
      }
      const started = Date.now();
      const session = actor.type === "agent" ? sessionFromPolicy(policy) : undefined;
      let rows: Awaited<ReturnType<typeof runSql>>;
      try {
        rows = await runSql(client, limits.timeoutMs, executedSql, params, session, requestId);
      } catch (err) {
        // The user canceled: report that instead of the driver's 57014 wording.
        if (requestId && consumeCanceled(requestId)) {
          throw new QueryDeckError("query canceled by user", "QUERY_CANCELED", 499);
        }
        throw err;
      }
      // A cancel that raced with completion leaves a stale marker behind.
      if (requestId) void consumeCanceled(requestId);
      const duration_ms = Date.now() - started;

      const objectName = c.scopes[0]?.table;
      const pii = objectName ? policy.controls.rows.piiClasses[objectName] : undefined;
      const wouldTruncate = rows.length > limits.maxRows;
      if (wouldTruncate && actor.type === "agent" && policy.controls.results.truncation === "deny") {
        throw QueryDeckError.blocked(
          `result has ${rows.length} rows; this policy refuses truncation — narrow the query or add LIMIT`,
          "RESULT_TRUNCATION_DENIED",
          413,
        );
      }
      const visible =
        actor.type === "agent"
          ? maskRows(rows.slice(0, limits.maxRows), policy.controls.fields, objectName, "query", pii)
          : rows.slice(0, limits.maxRows);
      const truncated = wouldTruncate;
      const remaining = truncated ? rows.slice(limits.maxRows) : [];
      const spool = truncated ? spoolRows(db, { actorId: actor.id, workspaceId, rows: remaining }) : null;
      const query_id = spool?.queryId ?? randomUUID();

      assertResultBytes(resultBytes(visible), limits.maxBytes);
      const columns = visible.length > 0 ? Object.keys(visible[0]!) : [];
      const summary = c.writes
        ? `write executed (${rows.length} affected/returned)`
        : `${rows.length} rows${truncated ? ` (truncated to ${limits.maxRows}, resume with ${query_id})` : ""}`;
      return {
        query_id,
        duration_ms,
        row_count: rows.length,
        columns,
        rows: visible,
        types: c.types,
        writes: c.writes,
        tables: c.tables,
        summary,
        truncated,
        next_offset: truncated ? 0 : null,
        masked: actor.type === "agent",
      };
    },
    (res) => res.summary,
  );
}
