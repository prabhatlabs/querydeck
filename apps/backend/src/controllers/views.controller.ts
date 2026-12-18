// Saved approved views (v2) — CRUD + human run. Execution lives in the engine slices.
import type { Context } from "hono";
import {
  HUMAN_ACTOR,
  QueryDeckError,
  createSavedView,
  deleteSavedView,
  getSavedView,
  listSavedViews,
  logQuery,
  openDb,
  updateSavedView,
} from "@querydeck/core";
import { runSqlSavedView, validateSqlSavedViewDefinition } from "@querydeck/sql";
import { runMongoSavedView } from "@querydeck/mongo";
import { isSqlSavedViewDefinition, type SavedViewDefinition, type SavedViewParam } from "@querydeck/types";
import {
  CreateSavedViewSchema,
  RunSavedViewSchema,
  UpdateSavedViewSchema,
  WorkspaceQuerySchema,
} from "@querydeck/types/zod";
import { parseBody, parseQuery } from "../http.js";

const db = openDb();

export async function listViewsHandler(c: Context) {
  const { workspace } = parseQuery(c, WorkspaceQuerySchema.partial());
  return c.json(listSavedViews(db, workspace));
}

function validateViewDefinition(definition: SavedViewDefinition, params: SavedViewParam[] | undefined) {
  if (isSqlSavedViewDefinition(definition)) {
    validateSqlSavedViewDefinition(definition, params);
  }
}

export async function createViewHandler(c: Context) {
  const body = await parseBody(c, CreateSavedViewSchema);
  validateViewDefinition(body.definition, body.params);
  const view = createSavedView(db, body);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: view.workspaceId,
    operation: `create_view:${view.name}`,
    policy_decision: "n/a",
    status: "success",
    summary: view.engine === "postgres" ? "sql" : "mongo-aggregate",
  });
  return c.json(view, 201);
}

export async function updateViewHandler(c: Context) {
  const body = await parseBody(c, UpdateSavedViewSchema);
  const current = getSavedView(db, c.req.param("id")!);
  if (!current) throw new QueryDeckError("saved view not found", "VIEW_NOT_FOUND", 404);
  validateViewDefinition(body.definition ?? current.definition, body.params ?? current.params);
  const view = updateSavedView(db, current.id, body);
  if (!view) throw new QueryDeckError("saved view not found", "VIEW_NOT_FOUND", 404);
  return c.json(view);
}

export async function deleteViewHandler(c: Context) {
  const ok = deleteSavedView(db, c.req.param("id")!);
  if (!ok) throw new QueryDeckError("saved view not found", "VIEW_NOT_FOUND", 404);
  return c.json({ deleted: true });
}

export async function runViewHandler(c: Context) {
  const view = getSavedView(db, c.req.param("id")!);
  if (!view) throw new QueryDeckError("saved view not found", "VIEW_NOT_FOUND", 404);
  const body = await parseBody(c, RunSavedViewSchema);
  const params = body.params ?? {};
  const result =
    view.engine === "postgres"
      ? await runSqlSavedView(db, HUMAN_ACTOR, view, params)
      : await runMongoSavedView(db, HUMAN_ACTOR, view, params);
  return c.json(result);
}
