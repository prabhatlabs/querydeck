// SQL execution with policy classification, timeout, logging, limits (spec §7.2, §9.4).
import { randomUUID } from "node:crypto";
import { LIMITS, type openDb, logQuery } from "@dbhub/core";
import { classifySql } from "../parser/engine.js";
import { getClientForWorkspace } from "../connection/pool.js";

export interface QueryResult {
  query_id: string;
  duration_ms: number;
  row_count: number;
  columns: string[];
  rows: unknown[];
  types: string[];
  writes: boolean;
  tables: string[];
  summary: string;
}

export async function executeQuery(
  db: ReturnType<typeof openDb>,
  opts: { workspaceId: string; connectionUri: string; sql: string; actorType: "human" | "agent"; actorId: string },
): Promise<QueryResult> {
  const started = Date.now();
  const sqlClient = getClientForWorkspace(opts.workspaceId, opts.connectionUri);
  const { types, writes, tables } = classifySql(opts.sql);

  if (opts.actorType === "agent" && writes) {
    const dur = Date.now() - started;
    logQuery(db, {
      duration_ms: dur, actor_type: opts.actorType, actor_id: opts.actorId,
      workspace_id: opts.workspaceId, operation: opts.sql.slice(0, 500),
      policy_decision: "blocked", status: "blocked", summary: `agent write attempt blocked (types=[${types.join(",")}])`,
    });
    throw Object.assign(new Error("raw SQL writes are not allowed for agents — use the structured sql_insert_record / sql_update_record / sql_delete_record tools (policy-gated)"), { code: "AGENT_WRITE_BLOCKED" });
  }

  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error(`query exceeded ${LIMITS.QUERY_TIMEOUT_MS}ms timeout`)), LIMITS.QUERY_TIMEOUT_MS);
    });
    const result: any = await Promise.race([sqlClient.unsafe(opts.sql), timeoutPromise]);
    const duration_ms = Date.now() - started;
    const rows = (Array.isArray(result) ? result : []) as unknown[];
    const columns = rows.length > 0 && typeof rows[0] === "object" && rows[0] !== null
      ? Object.keys(rows[0] as Record<string, unknown>)
      : [];
    const capped = rows.slice(0, LIMITS.MAX_ROWS);
    const byteSize = Buffer.byteLength(JSON.stringify(capped), "utf8");
    if (byteSize > LIMITS.MAX_RESULT_BYTES) {
      logQuery(db, {
        duration_ms, actor_type: opts.actorType, actor_id: opts.actorId,
        workspace_id: opts.workspaceId, operation: opts.sql.slice(0, 500),
        policy_decision: "blocked", status: "failure", summary: `result ${byteSize} bytes exceeds limit`,
      });
      throw new Error(`result exceeds ${LIMITS.MAX_RESULT_BYTES} bytes limit`);
    }
    const summary = writes ? `write executed (${rows.length} affected/returned)` : `${rows.length} rows`;
    logQuery(db, {
      duration_ms, actor_type: opts.actorType, actor_id: opts.actorId,
      workspace_id: opts.workspaceId, operation: opts.sql.slice(0, 500),
      policy_decision: "allowed", status: "success", summary,
    });
    return { query_id: randomUUID(), duration_ms, row_count: rows.length, columns, rows: capped, types, writes, tables, summary };
  } catch (err: any) {
    const duration_ms = Date.now() - started;
    logQuery(db, {
      duration_ms, actor_type: opts.actorType, actor_id: opts.actorId,
      workspace_id: opts.workspaceId, operation: opts.sql.slice(0, 500),
      policy_decision: "allowed", status: "failure", summary: String(err?.message ?? err).slice(0, 200),
    });
    throw err;
  }
}
