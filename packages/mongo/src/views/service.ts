// Saved Mongo views (v2): parameterized find/aggregate templates. Placeholders are
// resolved as data (never code); the normal policy pipeline then runs.
import {
  QueryDeckError,
  evalMongoOperation,
  getMongoPolicy,
  mongoObjectAllowed,
  resolveTemplate,
  resolveViewParams,
  type Db,
} from "@querydeck/core";
import type { Actor, SavedViewDefinition, SavedViewParam, SavedViewPublic } from "@querydeck/types";
import { findDocs, aggregateDocs } from "../query/executor.js";
import { validateFilter, validatePipeline, validateProjection, validateSort } from "../validation/pipeline.js";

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

function sampleParams(params: SavedViewParam[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const param of params) {
    out[param.name] = param.type === "number" ? 0 : param.type === "boolean" ? false : "";
  }
  return out;
}

/**
 * Validate an agent-authored Mongo view against the agent's current base policy.
 * Uses the same validator + policy evaluation as the live pipeline (no connection).
 */
export function validateMongoSavedViewForAgent(
  db: Db,
  agentId: string,
  workspaceId: string,
  definition: SavedViewDefinition,
  params: SavedViewParam[] = [],
): void {
  const policy = getMongoPolicy(db, agentId, workspaceId);
  if (!definition.db || !definition.collection) {
    throw new QueryDeckError("Mongo saved view must define db and collection", "VIEW_INVALID", 400);
  }
  const sample = sampleParams(params);
  if (definition.kind === "mongo-find") {
    const scope = { db: definition.db, collection: definition.collection };
    const ev = evalMongoOperation(policy, "find", scope);
    if (!ev.allowed) {
      throw QueryDeckError.blocked(`find denied by agent policy (${ev.rule})`, "POLICY_DENIED", 403);
    }
    if (!mongoObjectAllowed(policy, scope)) {
      throw QueryDeckError.blocked(
        `object "${scope.db}.${scope.collection}" is not allowed by policy`,
        "OBJECT_DENIED",
        403,
      );
    }
    const filter = resolveTemplate(definition.filter ?? {}, sample) as Record<string, unknown>;
    validateFilter(filter, policy, { requireNonEmpty: true });
    validateProjection(definition.projection, policy);
    validateSort(definition.sort, policy);
    return;
  }
  if (definition.kind === "mongo-aggregate") {
    if (!definition.pipeline || definition.pipeline.length === 0) {
      throw new QueryDeckError("aggregate view must define a pipeline", "VIEW_INVALID", 400);
    }
    const scope = { db: definition.db, collection: definition.collection };
    const ev = evalMongoOperation(policy, "aggregate", scope);
    if (!ev.allowed) {
      throw QueryDeckError.blocked(`aggregate denied by agent policy (${ev.rule})`, "POLICY_DENIED", 403);
    }
    if (!mongoObjectAllowed(policy, scope)) {
      throw QueryDeckError.blocked(
        `object "${scope.db}.${scope.collection}" is not allowed by policy`,
        "OBJECT_DENIED",
        403,
      );
    }
    const pipeline = resolveTemplate(definition.pipeline, sample) as Record<string, unknown>[];
    validatePipeline(pipeline, policy);
    return;
  }
  throw new QueryDeckError(`unsupported Mongo view kind "${definition.kind}"`, "VIEW_INVALID", 400);
}
