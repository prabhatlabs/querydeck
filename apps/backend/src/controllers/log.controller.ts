// Unified log controller (spec §9.3).
import type { Context } from "hono";
import { openDb } from "@dbhub/core";

const db = openDb();

export async function listLogHandler(c: Context) {
  const limit = Math.min(Number(c.req.query("limit") ?? 50), 500);
  const actor = c.req.query("actor");
  const where = actor ? `WHERE actor_id = ?` : "";
  const stmt = actor
    ? db.prepare(`SELECT id, ts, duration_ms, actor_type, actor_id, workspace_id, operation, policy_decision, status, summary FROM query_log ${where} ORDER BY ts DESC, id DESC LIMIT ?`)
    : db.prepare(`SELECT id, ts, duration_ms, actor_type, actor_id, workspace_id, operation, policy_decision, status, summary FROM query_log ORDER BY ts DESC, id DESC LIMIT ?`);
  const rows = actor ? stmt.all(actor, limit) : stmt.all(limit);
  // Honest scope: log covers only DBHub-routed activity (spec §1)
  return c.json({ scope: "activity routed through DBHub only", rows });
}
