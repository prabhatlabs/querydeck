// Multi-statement transaction runner for the SQL editor: split on top-level
// semicolons, classify and policy-gate EVERY statement, then execute them in one
// transaction with the server-side timeout and session policy. All-or-nothing:
// a failing statement rolls the whole script back.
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
  splitSqlStatements,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, QueryResult } from "@querydeck/types";
import { classifySql, opOf } from "../parser/engine.js";
import { applySqlFetchCap, enforceSqlPolicy, hasExplicitSqlLimit } from "../parser/guard.js";
import { applySqlRowFilters, resolveSqlLineage } from "../parser/lineage.js";
import { ageFilterFor, resolveSqlAgeFilters } from "./age.js";
import { maskSqlRows } from "./mask.js";
import { assertSqlViewsOnly } from "./access.js";
import { isSqlFullScan, isSqlIntrospection, sqlCrossesSchemas } from "./policy-checks.js";
import { getClientForWorkspace } from "../connection/pool.js";
import { consumeCanceled } from "./cancel.js";
import { enforcePlanPolicy } from "./plan.js";
import { runSqlBatchResults, type SqlRow } from "./run.js";
import { sessionFromPolicy } from "./session.js";

// The runner owns the transaction, so a script must not open or close one.
const TRANSACTION_CONTROL = new Set([
  "begin",
  "start",
  "start transaction",
  "commit",
  "rollback",
  "abort",
  "end",
  "transaction",
  "savepoint",
  "release",
  "prepare transaction",
]);

export async function executeTransaction(
  db: Db,
  actor: Actor,
  workspaceId: string,
  sqlText: string,
  requestId?: string,
): Promise<QueryResult> {
  const entry = { actor, workspaceId, operation: `sql:transaction ${sqlText.slice(0, 500)}`, largeScan: false };
  return withQueryLog(
    db,
    entry,
    async () => {
      const slices = splitSqlStatements(sqlText);
      if (slices.length === 0) {
        throw new QueryDeckError("no SQL statements to run", "INVALID_QUERY", 400);
      }
      const classified = slices.map((slice) => ({ sql: slice.text, c: classifySql(slice.text) }));
      for (const { c } of classified) {
        if (c.types.some((t) => TRANSACTION_CONTROL.has(t))) {
          throw new QueryDeckError(
            "the transaction runner manages BEGIN/COMMIT — remove transaction control statements",
            "INVALID_QUERY",
            400,
          );
        }
      }
      if (actor.type === "agent" && classified.some(({ c }) => c.writes)) {
        throw QueryDeckError.blocked(
          "raw SQL writes are not allowed for agents — use the structured sql_insert_record / sql_update_record / sql_delete_record tools (policy-gated)",
          "AGENT_WRITE_BLOCKED",
          403,
        );
      }

      const checks = classified.flatMap(({ c }) =>
        c.scopes.length > 0
          ? c.scopes.map((s) => ({ op: opOf(c.types), schema: s.schema, table: s.table }))
          : [{ op: opOf(c.types) }],
      );
      const guard = resolveSqlGuard(db, actor, workspaceId, checks);
      const { limits, policy } = guard;
      const rowFilters = [...policy.controls.rows.mandatoryFilters, ...policy.controls.rows.defaultFilters];
      const ageNeeded = classified.map(({ c }) => {
        if (actor.type !== "agent") return false;
        if (policy.controls.rows.maxAgeDays == null || c.scopes.length === 0) return false;
        return !canBypassAgeWindow(guard, opOf(c.types), c.scopes[0]);
      });

      if (actor.type === "agent") {
        classified.forEach(({ sql, c }, index) => {
          enforceSqlPolicy(policy, c, sql);
          const isReadSelect = c.inspection.hasSelect && !c.writes && !c.isExplain;
          const fullScan =
            isSqlFullScan(c) &&
            rowFilters.length === 0 &&
            !ageNeeded[index] &&
            !policy.controls.results.autoInjectLimit;
          if (rowFilters.length > 0 && !isReadSelect) {
            throw QueryDeckError.blocked(
              "this policy requires row filters — use a structured read or a single SELECT without locking/DML",
              "ROW_FILTER_REQUIRED",
              403,
            );
          }
          if (ageNeeded[index] && !isReadSelect) {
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
              "this policy requires pagination — add a LIMIT clause to each query",
              "PAGINATION_REQUIRED",
              403,
            );
          }
          if (fullScan) {
            entry.largeScan = true;
            if (c.scopes.length === 0) {
              assertDangerousAllowed(db, actor, workspaceId, "postgres", "fullScan");
            } else {
              for (const scope of c.scopes) {
                assertDangerousAllowed(db, actor, workspaceId, "postgres", "fullScan", scope);
              }
            }
          }
          if (sqlCrossesSchemas(c)) {
            for (const scope of c.scopes) {
              assertDangerousAllowed(db, actor, workspaceId, "postgres", "crossCollection", scope);
            }
          }
          if (isSqlIntrospection(c) && policy.controls.objects.systemDeny) {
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
        });
      }

      // Resolve (and decrypt) only AFTER binding+policy pass.
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(
        db,
        workspaceId,
        "postgres",
        bindingTargetFor(db, actor, workspaceId),
      );
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const allScopes = classified.flatMap(({ c }) => c.scopes);
      if (actor.type === "agent" && policy.controls.objects.viewOnly && allScopes.length > 0) {
        await assertSqlViewsOnly(client, allScopes, policy, limits.timeoutMs);
      }
      const ageFilters = actor.type === "agent" && ageNeeded.some(Boolean)
        ? await resolveSqlAgeFilters(client, allScopes, policy, limits.timeoutMs)
        : new Map();
      const fetchCap = limits.maxRows + LIMITS.RESULT_PAGE_MAX_ROWS + 1;
      const executed = classified.map(({ sql, c }, index) => {
        if (actor.type !== "agent") return sql;
        const isReadSelect = c.inspection.hasSelect && !c.writes && !c.isExplain;
        let out = sql;
        if (isReadSelect && (rowFilters.length > 0 || ageNeeded[index])) {
          out = applySqlRowFilters(
            c,
            (scope) => {
              const list = [...rowFilters];
              if (ageNeeded[index]) {
                const age = ageFilterFor(ageFilters, scope);
                if (age) list.push(age);
              }
              return list;
            },
            sql,
          );
        }
        if (!c.isExplain) out = applySqlFetchCap(out, c, fetchCap);
        return out;
      });
      if (actor.type === "agent") {
        for (const statement of executed) {
          await enforcePlanPolicy(client, statement, policy, limits.timeoutMs);
        }
      }

      const started = Date.now();
      const session = actor.type === "agent" ? sessionFromPolicy(policy) : undefined;
      let perStatement: SqlRow[][];
      try {
        perStatement = await runSqlBatchResults(
          client,
          limits.timeoutMs,
          executed.map((sql) => ({ sql })),
          session,
          requestId,
        );
      } catch (err) {
        if (requestId && consumeCanceled(requestId)) {
          throw new QueryDeckError("query canceled by user", "QUERY_CANCELED", 499);
        }
        throw err;
      }
      if (requestId) void consumeCanceled(requestId);
      const duration_ms = Date.now() - started;

      let totalRows = 0;
      const visiblePer = perStatement.map((rows, index) => {
        totalRows += rows.length;
        if (actor.type !== "agent") return rows.slice(0, limits.maxRows);
        const c = classified[index]!.c;
        const lineage = resolveSqlLineage(c.ast);
        const masked = maskSqlRows(
          rows,
          policy.controls.fields,
          "query",
          lineage,
          policy.controls.rows.piiClasses,
        );
        return masked.slice(0, limits.maxRows);
      });
      if (totalRows > limits.maxRows) entry.largeScan = true;
      // Show the last statement that produced rows; the summary covers the rest.
      let shown: SqlRow[] = visiblePer[visiblePer.length - 1] ?? [];
      for (let i = visiblePer.length - 1; i >= 0; i--) {
        if (visiblePer[i]!.length > 0) {
          shown = visiblePer[i]!;
          break;
        }
      }
      assertResultBytes(resultBytes(shown), limits.maxBytes);
      const types = [...new Set(classified.flatMap(({ c }) => c.types))];
      const tables = [...new Set(classified.flatMap(({ c }) => c.tables))];
      const writes = classified.some(({ c }) => c.writes);
      return {
        query_id: randomUUID(),
        duration_ms,
        row_count: shown.length,
        columns: shown.length > 0 ? Object.keys(shown[0]!) : [],
        rows: shown,
        types,
        writes,
        tables,
        summary: `transaction committed: ${classified.length} statement${classified.length === 1 ? "" : "s"}, ${totalRows} row${totalRows === 1 ? "" : "s"} total`,
        truncated: false,
        next_offset: null,
        masked: actor.type === "agent",
      };
    },
    (res) => res.summary,
  );
}
