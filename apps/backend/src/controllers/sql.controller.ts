// SQL controllers (spec §7, §12.1). Thin over @dbhub/sql.
import type { Context } from "hono";
import { openDb, logQuery } from "@dbhub/core";
import { listSchemas, listTables, describeTable, executeQuery, explainQuery, readTablePage, toCsv, getClientForWorkspace } from "@dbhub/sql";
import { needWorkspace, needEngine } from "../ctx.js";
import { z } from "zod";

const db = openDb();

export async function listSchemasHandler(c: Context) {
  const ctx = needEngine(c.req.query("workspace"), c, "postgres");
  if (!ctx) return;
  return c.json(await listSchemas(getClientForWorkspace(ctx.w.id, ctx.uri)));
}

export async function listTablesHandler(c: Context) {
  const ctx = needEngine(c.req.query("workspace"), c, "postgres");
  if (!ctx) return;
  return c.json(await listTables(getClientForWorkspace(ctx.w.id, ctx.uri), c.req.query("schema") || undefined));
}

export async function describeTableHandler(c: Context) {
  const ctx = needEngine(c.req.query("workspace"), c, "postgres");
  if (!ctx) return;
  const schema = c.req.query("schema"), table = c.req.query("table");
  if (!schema || !table) return c.json({ error: "missing schema/table" }, 400);
  return c.json(await describeTable(getClientForWorkspace(ctx.w.id, ctx.uri), schema, table));
}

export async function readDataHandler(c: Context) {
  const ctx = needEngine(c.req.query("workspace"), c, "postgres");
  if (!ctx) return;
  const schema = c.req.query("schema"), table = c.req.query("table");
  if (!schema || !table) return c.json({ error: "missing schema/table" }, 400);
  try {
    const page = await readTablePage(ctx.w.id, ctx.uri, {
      schema, table,
      page: Number(c.req.query("page") ?? 1),
      pageSize: Number(c.req.query("pageSize") ?? 50),
      sortBy: c.req.query("sortBy") || undefined,
      sortDir: c.req.query("sortDir") === "desc" ? "desc" : "asc",
      filterCol: c.req.query("filterCol") || undefined,
      filterVal: c.req.query("filterVal") || undefined,
    });
    return c.json(page);
  } catch (e: any) { return c.json({ error: e.message }, 500); }
}

const querySchema = z.object({
  workspace: z.string(),
  sql: z.string().min(1).max(100_000),
  explain: z.boolean().optional(),
});

export async function runQueryHandler(c: Context) {
  const body = await c.req.json().catch(() => null);
  const parsed = querySchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);
  const ctx = needEngine(parsed.data.workspace, c, "postgres");
  if (!ctx) return;
  try {
    if (parsed.data.explain) {
      const res = await explainQuery(ctx.w.id, ctx.uri, parsed.data.sql);
      logQuery(db, { actor_type: "human", actor_id: "local", workspace_id: ctx.w.id, operation: `explain:${parsed.data.sql.slice(0, 200)}`, policy_decision: "allowed", status: "success", summary: res.warning });
      return c.json(res);
    }
    const res = await executeQuery(db, { workspaceId: ctx.w.id, connectionUri: ctx.uri, sql: parsed.data.sql, actorType: "human", actorId: "local" });
    return c.json(res);
  } catch (e: any) {
    return c.json({ error: e.message, code: e.code ?? "QUERY_FAILED" }, e.code === "AGENT_WRITE_BLOCKED" ? 403 : 500);
  }
}

export async function exportDataHandler(c: Context) {
  const ctx = needEngine(c.req.query("workspace"), c, "postgres");
  if (!ctx) return;
  const schema = c.req.query("schema"), table = c.req.query("table"), format = c.req.query("format") ?? "csv";
  if (!schema || !table) return c.json({ error: "missing schema/table" }, 400);
  try {
    const page = await readTablePage(ctx.w.id, ctx.uri, { schema, table, page: 1, pageSize: 200 });
    if (format === "json") {
      c.header("Content-Type", "application/json");
      c.header("Content-Disposition", `attachment; filename="${table}.json"`);
      return c.body(JSON.stringify(page.rows, null, 2));
    }
    c.header("Content-Type", "text/csv");
    c.header("Content-Disposition", `attachment; filename="${table}.csv"`);
    return c.body(toCsv(page.columns, page.rows as Record<string, unknown>[]));
  } catch (e: any) { return c.json({ error: e.message }, 500); }
}
