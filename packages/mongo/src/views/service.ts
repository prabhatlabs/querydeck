// Saved Mongo views (v2): parameterized find/aggregate templates. Placeholders are
// resolved as data (never code); the normal policy pipeline then runs.
import { QueryDeckError, resolveTemplate, resolveViewParams, type Db } from "@querydeck/core";
import type { Actor, SavedViewPublic } from "@querydeck/types";
import { findDocs, aggregateDocs } from "../query/executor.js";

export async function runMongoSavedView(
  db: Db,
  actor: Actor,
  view: SavedViewPublic,
  inputParams: Record<string, unknown> = {},
) {
  if (view.engine !== "mongodb") {
    throw new QueryDeckError("this saved view belongs to a SQL workspace", "VIEW_ENGINE_MISMATCH", 400);
  }
  const def = view.definition;
  if (!def.db || !def.collection) {
    throw new QueryDeckError("Mongo saved view must define db and collection", "VIEW_INVALID", 400);
  }
  const params = resolveViewParams(view.params, inputParams);
  if (def.kind === "mongo-find") {
    const filter = resolveTemplate(def.filter ?? {}, params) as Record<string, unknown>;
    return findDocs(db, actor, view.workspaceId, {
      db: def.db,
      collection: def.collection,
      filter,
      projection: def.projection,
      sort: def.sort,
      limit: def.limit,
    });
  }
  if (def.kind === "mongo-aggregate") {
    if (!def.pipeline || def.pipeline.length === 0) {
      throw new QueryDeckError("aggregate view must define a pipeline", "VIEW_INVALID", 400);
    }
    const pipeline = resolveTemplate(def.pipeline, params) as Record<string, unknown>[];
    return aggregateDocs(db, actor, view.workspaceId, { db: def.db, collection: def.collection, pipeline });
  }
  throw new QueryDeckError(`unsupported Mongo view kind "${def.kind}"`, "VIEW_INVALID", 400);
}
