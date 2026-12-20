// Multi-statement transaction runner for the SQL editor: split on top-level
// semicolons, classify and policy-gate EVERY statement, then execute them in one
// transaction with the server-side timeout and session policy. All-or-nothing:
// a failing statement rolls the whole script back.
import { randomUUID } from "node:crypto";
import {
  QueryDeckError,
  assertResultBytes,
  bindingTargetFor,
  maskRows,
  resolveSqlGuard,
  resolveWorkspaceForEngine,
  resultBytes,
  splitSqlStatements,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, QueryResult } from "@querydeck/types";
import { classifySql, opOf } from "../parser/engine.js";
import { enforceSqlPolicy, injectLimit, injectRowFilters } from "../parser/guard.js";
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
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `sql:transaction ${sqlText.slice(0, 500)}` },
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

      const executed = classified.map(({ sql, c }) => {
        if (actor.type !== "agent") return sql;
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
          return injectRowFilters(sql, rowFilters, limits.maxRows + 1);
        }
        if (policy.controls.results.autoInjectLimit && canWrap) return injectLimit(sql, limits.maxRows + 1);
        return sql;
      });

      // Resolve (and decrypt) only AFTER binding+policy pass.
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(
        db,
        workspaceId,
        "postgres",
        bindingTargetFor(db, actor, workspaceId),
      );
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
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
        const capped = rows.slice(0, limits.maxRows);
        if (actor.type !== "agent") return capped;
        const c = classified[index]!.c;
        const objectName = c.scopes[0]?.table;
        const pii = objectName ? policy.controls.rows.piiClasses[objectName] : undefined;
        return maskRows(capped, policy.controls.fields, objectName, "query", pii);
      });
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
