import { isSqlSavedViewDefinition, type SavedViewDefinition, type SavedViewParam } from "@querydeck/types";
import { errorMessage } from "../../lib/valueUtils";

export type ViewEngine = "postgres" | "mongodb";

export function defaultParams(): SavedViewParam[] {
  return [{ name: "id", type: "string", required: true }];
}

export const DEFAULT_SQL_QUERY = `SELECT id, name, email
FROM public.users
WHERE id = :id
ORDER BY created_at DESC
LIMIT 100`;

export const DEFAULT_MONGO_PIPELINE: Record<string, unknown>[] = [{ $match: { _id: ":id" } }, { $limit: 100 }];

/** Raw authoring state for an engine-specific view definition. */
export interface ViewDefinitionDraft {
  sqlText: string;
  db: string;
  collection: string;
  pipelineText: string;
}

export function defaultViewDraft(engine: ViewEngine): ViewDefinitionDraft {
  return {
    sqlText: DEFAULT_SQL_QUERY,
    db: engine === "mongodb" ? "app" : "",
    collection: engine === "mongodb" ? "users" : "",
    pipelineText: JSON.stringify(DEFAULT_MONGO_PIPELINE, null, 2),
  };
}

export function draftFromDefinition(definition: SavedViewDefinition): ViewDefinitionDraft {
  if (isSqlSavedViewDefinition(definition)) {
    return { ...defaultViewDraft("postgres"), sqlText: definition.sql };
  }
  return {
    ...defaultViewDraft("mongodb"),
    db: definition.db,
    collection: definition.collection,
    pipelineText: JSON.stringify(definition.pipeline, null, 2),
  };
}

export type ParseViewParamsResult = { params: unknown } | { issues: string[] };

/** Parse the raw parameters JSON used by the create/edit/save view flows. */
export function parseViewParams(paramsText: string): ParseViewParamsResult {
  try {
    return { params: paramsText.trim() ? JSON.parse(paramsText) : [] };
  } catch (err) {
    return { issues: [`Parameters: ${errorMessage(err, "Invalid JSON")}`] };
  }
}

export type ParseViewDraftResult = { definition: SavedViewDefinition; params: unknown } | { issues: string[] };

function composeDefinition(
  engine: ViewEngine,
  draft: ViewDefinitionDraft,
  issues: string[],
): SavedViewDefinition | null {
  if (engine === "postgres") {
    if (!draft.sqlText.trim()) {
      issues.push("SQL: enter a SQL statement");
      return null;
    }
    return { sql: draft.sqlText };
  }

  const db = draft.db.trim();
  const collection = draft.collection.trim();
  if (!db || !collection) {
    issues.push("Select a database and collection for this MongoDB view.");
    return null;
  }
  try {
    const pipeline = JSON.parse(draft.pipelineText);
    if (!Array.isArray(pipeline) || pipeline.length === 0) {
      issues.push("Pipeline: must be a non-empty JSON array of stages");
      return null;
    }
    if (pipeline.some((stage) => !stage || typeof stage !== "object" || Array.isArray(stage))) {
      issues.push("Pipeline: each stage must be a JSON object");
      return null;
    }
    return { db, collection, pipeline: pipeline as Record<string, unknown>[] };
  } catch (err) {
    issues.push(`Pipeline: ${errorMessage(err, "Invalid JSON")}`);
    return null;
  }
}

/** Compose the engine-specific editor fields and params JSON into a submit-ready draft. */
export function parseViewDraft(
  engine: ViewEngine,
  draft: ViewDefinitionDraft,
  paramsText: string,
): ParseViewDraftResult {
  const issues: string[] = [];
  const definition = composeDefinition(engine, draft, issues);
  const parsedParams = parseViewParams(paramsText);
  if ("issues" in parsedParams) issues.push(...parsedParams.issues);
  const params = "params" in parsedParams ? parsedParams.params : [];
  if (issues.length > 0 || definition === null) {
    return { issues: issues.length > 0 ? issues : ["Definition: invalid view definition"] };
  }
  return { definition, params };
}

/** `sql` for PostgreSQL, `db.collection` for MongoDB. */
export function viewTarget(definition: SavedViewDefinition): string {
  if (isSqlSavedViewDefinition(definition)) return "sql";
  return `${definition.db}.${definition.collection}`;
}
