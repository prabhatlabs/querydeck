// SQL execution through the shared pipeline (spec §7.2, §9.4): resolve workspace →
// classify (fail-closed allowlist) → agent raw-write block → policy gate (ALL
// referenced tables) → effective limits → execute with server-side timeout → caps →
// ONE audit log entry via withQueryLog. REST and MCP call this same function.
import { randomUUID } from "node:crypto";
import {
  QueryDeckError,
  assertResultBytes,
  guardSql,
  resolveWorkspaceForEngine,
  resultBytes,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, QueryResult } from "@querydeck/types";
import { classifySql, opOf } from "../parser/engine.js";
import { getClientForWorkspace } from "../connection/pool.js";
import { runSql } from "./run.js";

export async function executeQuery(db: Db, actor: Actor, workspaceId: string, sql: string): Promise<QueryResult> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `sql:query ${sql.slice(0, 500)}` },
    async () => {
      const { types, writes, tables, scopes } = classifySql(sql);
      if (actor.type === "agent" && writes) {
        throw QueryDeckError.blocked(
          "raw SQL writes are not allowed for agents — use the structured sql_insert_record / sql_update_record / sql_delete_record tools (policy-gated)",
          "AGENT_WRITE_BLOCKED",
          403,
        );
      }
      const op = opOf(types);
      const checks = scopes.length > 0 ? scopes.map((s) => ({ op, schema: s.schema, table: s.table })) : [{ op }];
      const limits = guardSql(db, actor, workspaceId, checks);
      // Resolve (and decrypt) only AFTER binding+policy pass.
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const client = getClientForWorkspace(workspaceId, uri, ssl);
      const started = Date.now();
      const rows = await runSql(client, limits.timeoutMs, sql);
      const duration_ms = Date.now() - started;
      const capped = rows.slice(0, limits.maxRows);
      assertResultBytes(resultBytes(capped), limits.maxBytes);
      const columns = capped.length > 0 ? Object.keys(capped[0]!) : [];
      const summary = writes ? `write executed (${rows.length} affected/returned)` : `${rows.length} rows`;
      return {
        query_id: randomUUID(),
        duration_ms,
        row_count: rows.length,
        columns,
        rows: capped,
        types,
        writes,
        tables,
        summary,
      };
    },
    (res) => res.summary,
  );
}
