// Structured SQL write tools (spec §7.2 Phase 4). No unrestricted raw-SQL write tool:
// writes are explicit statement builders with parameterized values.
import { LIMITS, type openDb, logQuery } from "@dbhub/core";
import { getClientForWorkspace } from "../connection/pool.js";

function ident(name: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) throw new Error(`invalid identifier: ${name}`);
  return `"${name}"`;
}

export async function insertRecord(
  db: ReturnType<typeof openDb>,
  opts: { workspaceId: string; uri: string; schema: string; table: string; record: Record<string, unknown>; actorType: "human" | "agent"; actorId: string },
) {
  const sql = getClientForWorkspace(opts.workspaceId, opts.uri);
  const started = Date.now();
  const cols = Object.keys(opts.record);
  if (!cols.length) throw new Error("record must have at least one field");
  const colList = cols.map(ident).join(", ");
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
  const values = cols.map((c) => opts.record[c]);
  try {
    const rows: any = await sql.unsafe(`INSERT INTO ${ident(opts.schema)}.${ident(opts.table)} (${colList}) VALUES (${placeholders}) RETURNING *`, values as any);
    const duration_ms = Date.now() - started;
    logQuery(db, { duration_ms, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `sql:insert ${opts.schema}.${opts.table} (${colList})`, policy_decision: "allowed", status: "success", summary: `inserted ${rows.length}` });
    return { duration_ms, rows: JSON.parse(JSON.stringify(rows)) };
  } catch (e: any) {
    logQuery(db, { duration_ms: Date.now() - started, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `sql:insert ${opts.schema}.${opts.table}`, policy_decision: "allowed", status: "failure", summary: String(e?.message ?? e).slice(0, 200) });
    throw e;
  }
}

export async function updateRecord(
  db: ReturnType<typeof openDb>,
  opts: { workspaceId: string; uri: string; schema: string; table: string; set: Record<string, unknown>; where: Record<string, unknown>; actorType: "human" | "agent"; actorId: string },
) {
  const sql = getClientForWorkspace(opts.workspaceId, opts.uri);
  const started = Date.now();
  const setCols = Object.keys(opts.set);
  const whereCols = Object.keys(opts.where);
  if (!setCols.length) throw new Error("set must have at least one field");
  if (!whereCols.length) throw new Error("refusing update without WHERE — would touch every row");
  const setIdx: Record<string, number> = Object.fromEntries(setCols.map((c, i) => [c, i + 1]));
  const whereIdx: Record<string, number> = Object.fromEntries(whereCols.map((c, i) => [c, setCols.length + i + 1]));
  const setSql = setCols.map((c) => `${ident(c)} = $${setIdx[c]}`).join(", ");
  const whereSql = whereCols.map((c) => `${ident(c)} = $${whereIdx[c]}`).join(" AND ");
  const values = [...setCols.map((c) => opts.set[c]), ...whereCols.map((c) => opts.where[c])];
  try {
    const rows: any = await sql.unsafe(`UPDATE ${ident(opts.schema)}.${ident(opts.table)} SET ${setSql} WHERE ${whereSql} RETURNING *`, values as any);
    const duration_ms = Date.now() - started;
    logQuery(db, { duration_ms, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `sql:update ${opts.schema}.${opts.table} where ${whereSql}`, policy_decision: "allowed", status: "success", summary: `updated ${rows.length}` });
    return { duration_ms, rows: JSON.parse(JSON.stringify(rows)) };
  } catch (e: any) {
    logQuery(db, { duration_ms: Date.now() - started, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `sql:update ${opts.schema}.${opts.table}`, policy_decision: "allowed", status: "failure", summary: String(e?.message ?? e).slice(0, 200) });
    throw e;
  }
}

export async function deleteRecord(
  db: ReturnType<typeof openDb>,
  opts: { workspaceId: string; uri: string; schema: string; table: string; where: Record<string, unknown>; actorType: "human" | "agent"; actorId: string },
) {
  const sql = getClientForWorkspace(opts.workspaceId, opts.uri);
  const started = Date.now();
  const whereCols = Object.keys(opts.where);
  if (!whereCols.length) throw new Error("refusing delete without WHERE — would remove every row");
  const whereSql = whereCols.map((c, i) => `${ident(c)} = $${i + 1}`).join(" AND ");
  try {
    const rows: any = await sql.unsafe(`DELETE FROM ${ident(opts.schema)}.${ident(opts.table)} WHERE ${whereSql} RETURNING *`, whereCols.map((c) => opts.where[c]) as any);
    const duration_ms = Date.now() - started;
    logQuery(db, { duration_ms, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `sql:delete ${opts.schema}.${opts.table} where ${whereSql}`, policy_decision: "allowed", status: "success", summary: `deleted ${rows.length}` });
    return { duration_ms, rows: JSON.parse(JSON.stringify(rows)) };
  } catch (e: any) {
    logQuery(db, { duration_ms: Date.now() - started, actor_type: opts.actorType, actor_id: opts.actorId, workspace_id: opts.workspaceId, operation: `sql:delete ${opts.schema}.${opts.table}`, policy_decision: "allowed", status: "failure", summary: String(e?.message ?? e).slice(0, 200) });
    throw e;
  }
}
