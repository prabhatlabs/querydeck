// Saved Mongo views (v2): parameterized aggregation pipelines. Placeholders are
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
import {
  isSqlSavedViewDefinition,
  type Actor,
  type SavedViewDefinition,
  type SavedViewParam,
  type SavedViewPublic,
} from "@querydeck/types";
import { aggregateDocs } from "../query/executor.js";
import { assertMongoCrossCollectionPolicy } from "../query/access.js";
import { validatePipeline, scanCrossCollectionTargets } from "../validation/pipeline.js";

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
  if (isSqlSavedViewDefinition(def)) {
    throw new QueryDeckError("MongoDB saved view must define db and collection", "VIEW_INVALID", 400);
  }
  if (!def.db || !def.collection) {
    throw new QueryDeckError("MongoDB saved view must define db and collection", "VIEW_INVALID", 400);
  }
  if (!Array.isArray(def.pipeline) || def.pipeline.length === 0) {
    throw new QueryDeckError("MongoDB saved view must define a non-empty pipeline", "VIEW_INVALID", 400);
  }
  const params = resolveViewParams(view.params, inputParams);
  const pipeline = resolveTemplate(def.pipeline, params) as Record<string, unknown>[];
  return aggregateDocs(db, actor, view.workspaceId, { db: def.db, collection: def.collection, pipeline });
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
  if (isSqlSavedViewDefinition(definition)) {
    throw new QueryDeckError("MongoDB saved view must define db and collection", "VIEW_INVALID", 400);
  }
  if (!definition.db || !definition.collection) {
    throw new QueryDeckError("MongoDB saved view must define db and collection", "VIEW_INVALID", 400);
  }
  if (!Array.isArray(definition.pipeline) || definition.pipeline.length === 0) {
    throw new QueryDeckError("MongoDB saved view must define a non-empty pipeline", "VIEW_INVALID", 400);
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
  const sample = sampleParams(params);
  const pipeline = resolveTemplate(definition.pipeline, sample) as Record<string, unknown>[];
  validatePipeline(pipeline, policy);
  for (const target of scanCrossCollectionTargets(pipeline)) {
    assertMongoCrossCollectionPolicy(
      db,
      { type: "agent", id: agentId },
      workspaceId,
      definition.db,
      target,
      policy,
    );
  }
}
