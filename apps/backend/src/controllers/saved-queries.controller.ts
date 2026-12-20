// Personal saved queries (human-only editor snippets). They are never executed
// here: the UI loads a definition back into the editor, and the normal SQL/Mongo
// endpoints gate the actual run.
import type { Context } from "hono";
import {
  QueryDeckError,
  createSavedQuery,
  deleteSavedQuery,
  listSavedQueries,
  openDb,
  updateSavedQuery,
} from "@querydeck/core";
import { CreateSavedQuerySchema, SavedQueryListQuerySchema, UpdateSavedQuerySchema } from "@querydeck/types/zod";
import { parseBody, parseQuery } from "../http.js";

const db = openDb();

export async function listSavedQueriesHandler(c: Context) {
  const { workspace } = parseQuery(c, SavedQueryListQuerySchema);
  return c.json(listSavedQueries(db, workspace));
}

export async function createSavedQueryHandler(c: Context) {
  const body = await parseBody(c, CreateSavedQuerySchema);
  return c.json(
    createSavedQuery(db, {
      workspaceId: body.workspace,
      name: body.name,
      description: body.description,
      definition: body.definition,
    }),
    201,
  );
}

export async function updateSavedQueryHandler(c: Context) {
  const id = c.req.param("id") ?? "";
  const body = await parseBody(c, UpdateSavedQuerySchema);
  const updated = updateSavedQuery(db, id, {
    name: body.name,
    description: body.description,
    definition: body.definition,
  });
  if (!updated) throw new QueryDeckError("saved query not found", "SAVED_QUERY_NOT_FOUND", 404);
  return c.json(updated);
}

export async function deleteSavedQueryHandler(c: Context) {
  const id = c.req.param("id") ?? "";
  if (!deleteSavedQuery(db, id)) throw new QueryDeckError("saved query not found", "SAVED_QUERY_NOT_FOUND", 404);
  return c.json({ deleted: true });
}
