// Unified log controller (spec §9.3). Data access lives in core (listLog / purgeLog), not here.
// The purge route is human-session-only: agents cannot delete log entries (spec §9.3).
import type { Context } from "hono";
import { openDb, listLog, purgeLog, logQuery, HUMAN_ACTOR } from "@querydeck/core";
import { LogQuerySchema, PurgeLogSchema } from "@querydeck/types/zod";
import { parseQuery, parseBody } from "../http.js";

const db = openDb();

export async function listLogHandler(c: Context) {
  const query = parseQuery(c, LogQuerySchema);
  const rows = listLog(db, query);
  // Honest scope: log covers only QueryDeck-routed activity (spec §1)
  return c.json({ scope: "activity routed through QueryDeck only", rows });
}

export async function purgeLogHandler(c: Context) {
  const body = await parseBody(c, PurgeLogSchema);
  const deleted = purgeLog(db, body);
  // Audited AFTER the delete so "delete all" still leaves one record of the purge.
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: null,
    operation: body.scope === "all" ? "purge_log:all" : `purge_log:older-than:${body.days}d`,
    policy_decision: "n/a",
    status: "success",
    summary: `${deleted} log ${deleted === 1 ? "entry" : "entries"} deleted`,
  });
  return c.json({ ok: true, deleted });
}
