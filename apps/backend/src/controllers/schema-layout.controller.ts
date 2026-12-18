// Schema canvas layout — read/write the remembered node positions of one schema graph.
// UI metadata only: it never touches the target database and never passes the policy
// pipeline, because no query is executed here.
import type { Context } from "hono";
import { QueryDeckError, deleteSchemaLayout, getSchemaLayout, openDb, saveSchemaLayout } from "@querydeck/core";
import { SaveSchemaLayoutSchema, SchemaLayoutQuerySchema } from "@querydeck/types/zod";
import { parseBody, parseQuery } from "../http.js";

const db = openDb();

export async function getSchemaLayoutHandler(c: Context) {
  const { workspace, engine, scope } = parseQuery(c, SchemaLayoutQuerySchema);
  return c.json(getSchemaLayout(db, { workspaceId: workspace, engine, scope }));
}

export async function saveSchemaLayoutHandler(c: Context) {
  const body = await parseBody(c, SaveSchemaLayoutSchema);
  const layout = saveSchemaLayout(db, {
    workspaceId: body.workspace,
    engine: body.engine,
    scope: body.scope,
    positions: body.positions,
    viewport: body.viewport ?? null,
    hiddenNodes: body.hiddenNodes ?? [],
  });
  return c.json(layout);
}

export async function deleteSchemaLayoutHandler(c: Context) {
  const { workspace, engine, scope } = parseQuery(c, SchemaLayoutQuerySchema);
  const ok = deleteSchemaLayout(db, { workspaceId: workspace, engine, scope });
  if (!ok) throw new QueryDeckError("schema layout not found", "SCHEMA_LAYOUT_NOT_FOUND", 404);
  return c.json({ deleted: true });
}
