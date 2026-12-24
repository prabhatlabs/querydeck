// SQL execution through the shared pipeline (spec §7.2, §9.4): resolve workspace →
// classify (fail-closed allowlist) → agent raw-write block → policy gate (ALL
// referenced tables) → v2 statement/object/field/row controls → plan budget → execute
// with server-side timeout → caps + masking + spool → ONE audit log entry.
// REST and MCP call this same function.
import { randomUUID } from "node:crypto";
import {
  QueryDeckError,
  LIMITS,
  assertDangerousAllowed,
  assertResultBytes,
  bindingTargetFor,
  canBypassAgeWindow,
  dangerousAllowed,
  markElevated,
  resolveSqlGuard,
  resolveWorkspaceForEngine,
  resultBytes,
  spoolRows,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, QueryResult } from "@querydeck/types";
import { classifySql, opOf } from "../parser/engine.js";
import { applySqlFetchCap, enforceSqlPolicy, hasExplicitSqlLimit } from "../parser/guard.js";
import { applySqlRowFilters, resolveSqlLineage } from "../parser/lineage.js";
import { getClientForWorkspace } from "../connection/pool.js";
import { consumeCanceled } from "./cancel.js";
import { runSql } from "./run.js";
import { sessionFromPolicy } from "./session.js";
import { enforcePlanPolicy } from "./plan.js";
import { maskSqlRows } from "./mask.js";
import { assertSqlFunctionsAllowed, assertSqlViewBasesAllowed, assertSqlViewsOnly } from "./access.js";
import { isSqlFullScan, isSqlIntrospection, sqlCrossesSchemas } from "./policy-checks.js";
import { ageFilterFor, resolveSqlAgeFilters } from "./age.js";

export async function executeQuery(
  db: Db,
  actor: Actor,
  workspaceId: string,
  sql: string,
  params?: unknown[],
  requestId?: string,
): Promise<QueryResult> {
  const entry = { actor, workspaceId, operation: `sql:query ${sql.slice(0, 500)}`, largeScan: false };
  return withQueryLog(
    db,
    entry,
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

      const isReadSelect = c.inspection.hasSelect && !c.writes && !c.isExplain;
      const rowFilters = [...policy.controls.rows.mandatoryFilters, ...policy.controls.rows.defaultFilters];
      const hasRowFilters = rowFilters.length > 0;
      const needsAgeCheck =
        actor.type === "agent" && policy.controls.rows.maxAgeDays != null && c.scopes.length > 0;
      let ageBypassed = !needsAgeCheck;
      if (needsAgeCheck) {
        ageBypassed = c.scopes.every((scope) => canBypassAgeWindow(guard, op, scope));
      }
      const hasAgeWindow = needsAgeCheck && !ageBypassed;
      const fullScan =
        isSqlFullScan(c) &&
        !hasRowFilters &&
        !hasAgeWindow &&
        !policy.controls.results.autoInjectLimit;
      const introspection = isSqlIntrospection(c);
      const crossesSchemas = sqlCrossesSchemas(c);
      entry.largeScan = fullScan;

      if (actor.type === "agent") {
        enforceSqlPolicy(policy, c, sql);
        if (hasRowFilters && !isReadSelect) {
          throw QueryDeckError.blocked(
            "this policy requires row filters — use a structured read or a single SELECT without locking/DML",
            "ROW_FILTER_REQUIRED",
            403,
          );
        }
        if (hasAgeWindow && !isReadSelect) {
          throw QueryDeckError.blocked(
            `this policy enforces rows.maxAgeDays=${policy.controls.rows.maxAgeDays} — use a structured read or a single SELECT without locking/DML`,
            "MAX_AGE_UNENFORCEABLE",
            403,
          );
        }
        if (
          isReadSelect &&
          c.scopes.length > 0 &&
          policy.controls.results.requirePagination &&
          !hasExplicitSqlLimit(c) &&
          !policy.controls.results.autoInjectLimit
        ) {
          throw QueryDeckError.blocked(
            "this policy requires pagination — add a LIMIT clause to the query",
            "PAGINATION_REQUIRED",
            403,
          );
        }
        if (fullScan && !policy.controls.objects.viewOnly) {
          if (c.scopes.length === 0) {
            assertDangerousAllowed(db, actor, workspaceId, "postgres", "fullScan");
          } else {
            for (const scope of c.scopes) {
              assertDangerousAllowed(db, actor, workspaceId, "postgres", "fullScan", scope);
            }
          }
        }
        if (crossesSchemas) {
          for (const scope of c.scopes) {
            assertDangerousAllowed(db, actor, workspaceId, "postgres", "crossCollection", scope);
          }
        }
        if (introspection && policy.controls.objects.systemDeny) {
          const scope = c.scopes[0];
          if (!dangerousAllowed(db, actor, workspaceId, "postgres", "fullScan", scope)) {
            throw QueryDeckError.blocked(
              "server introspection (SHOW / current_user / version / current_setting / file functions) is not allowed for agents",
              "INTROSPECTION_DENIED",
              403,
            );
          }
          if (!policy.controls.dangerous.fullScan) markElevated();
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
        await assertSqlFunctionsAllowed(client, c.ast, limits.timeoutMs);
        if (policy.controls.objects.viewOnly && c.scopes.length > 0) {
          await assertSqlViewsOnly(client, c.scopes, policy, limits.timeoutMs);
          if (fullScan) {
            for (const scope of c.scopes) {
              assertDangerousAllowed(db, actor, workspaceId, "postgres", "fullScan", scope);
            }
          }
        }
        if (c.scopes.length > 0) {
          await assertSqlViewBasesAllowed(client, c.scopes, policy, limits.timeoutMs);
        }
      }
      let executedSql = sql;
      const ageFilters = hasAgeWindow
        ? await resolveSqlAgeFilters(client, c.scopes, policy, limits.timeoutMs)
        : new Map();
      if (isReadSelect && (hasRowFilters || hasAgeWindow)) {
        executedSql = applySqlRowFilters(
          c,
          (scope) => {
            const filters = [...rowFilters];
            const age = ageFilterFor(ageFilters, scope);
            if (age) filters.push(age);
            return filters;
          },
          sql,
        );
      }
      if (!c.isExplain) {
        // Bound server transfer to visible page + spool capacity (+1 row to detect
        // a remaining tail) without silently dropping the resumable remainder.
        const fetchCap = limits.maxRows + LIMITS.RESULT_PAGE_MAX_ROWS + 1;
        executedSql = applySqlFetchCap(executedSql, c, fetchCap);
      }

      if (actor.type === "agent") {
        await enforcePlanPolicy(client, executedSql, policy, limits.timeoutMs, params);
      }
      const started = Date.now();
      const session = actor.type === "agent" ? sessionFromPolicy(policy) : undefined;
      let rows: Awaited<ReturnType<typeof runSql>>;
      try {
        rows = await runSql(client, limits.timeoutMs, executedSql, params, session, requestId, actor.type === "agent");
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

      const lineage = resolveSqlLineage(c.ast);
      const allRows =
        actor.type === "agent"
          ? maskSqlRows(rows, policy.controls.fields, "query", lineage, policy.controls.rows.piiClasses)
          : rows;
      const wouldTruncate = allRows.length > limits.maxRows;
      if (wouldTruncate) entry.largeScan = true;
      if (wouldTruncate && actor.type === "agent" && policy.controls.results.truncation === "deny") {
        throw QueryDeckError.blocked(
          `result has ${allRows.length} rows; this policy refuses truncation — narrow the query or add LIMIT`,
          "RESULT_TRUNCATION_DENIED",
          413,
        );
      }
      const visible = allRows.slice(0, limits.maxRows);
      const truncated = wouldTruncate;
      // Only masked rows are ever spooled (raw protected values never hit storage).
      const remaining = truncated
        ? allRows.slice(limits.maxRows, limits.maxRows + LIMITS.RESULT_PAGE_MAX_ROWS)
        : [];
      const spool = truncated
        ? spoolRows(db, {
            actorId: actor.id,
            workspaceId,
            rows: remaining,
            maxBytes: limits.maxBytes,
            scopes: actor.type === "agent" ? c.scopes : [],
          })
        : null;
      const query_id = spool?.queryId ?? randomUUID();

      assertResultBytes(resultBytes(visible), limits.maxBytes);
      const columns = visible.length > 0 ? Object.keys(visible[0]!) : [];
      const summary = c.writes
        ? `write executed (${rows.length} affected/returned)`
        : `${allRows.length} rows${truncated ? ` (truncated to ${limits.maxRows}, resume with ${query_id})` : ""}`;
      return {
        query_id,
        duration_ms,
        row_count: allRows.length,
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
