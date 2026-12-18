import type { SavedViewDefinition, SavedViewKind, SavedViewParam } from "@querydeck/types";
import { errorMessage } from "../../lib/valueUtils";

export type ViewEngine = "postgres" | "mongodb";

export const VIEW_KINDS_BY_ENGINE: Record<ViewEngine, readonly SavedViewKind[]> = {
  postgres: ["sql-table", "sql-query"],
  mongodb: ["mongo-find", "mongo-aggregate"],
};

export function defaultDefinition(engine: ViewEngine): SavedViewDefinition {
  return engine === "postgres"
    ? { kind: "sql-table", schema: "public", table: "users", where: { id: ":id" }, limit: 100 }
    : { kind: "mongo-find", db: "app", collection: "users", filter: { _id: ":id" }, limit: 100 };
}

export function defaultParams(): SavedViewParam[] {
  return [{ name: "id", type: "string", required: true }];
}

export const DEFAULT_SQL_QUERY = `SELECT id, name, email
FROM public.users
WHERE name ILIKE $1
ORDER BY created_at DESC
LIMIT 100`;

export const DEFAULT_MONGO_PIPELINE: Record<string, unknown>[] = [{ $match: { _id: ":id" } }, { $limit: 100 }];

/** Raw authoring state for a view definition, split by editor kind. */
export interface ViewDefinitionDraft {
  kind: SavedViewKind;
  /** JSON definition for sql-table and mongo-find. */
  definitionText: string;
  sqlText: string;
  db: string;
  collection: string;
  pipelineText: string;
}

export function defaultViewDraft(engine: ViewEngine): ViewDefinitionDraft {
  return {
    kind: engine === "postgres" ? "sql-table" : "mongo-find",
    definitionText: JSON.stringify(defaultDefinition(engine), null, 2),
    sqlText: DEFAULT_SQL_QUERY,
    db: engine === "mongodb" ? "app" : "",
    collection: engine === "mongodb" ? "users" : "",
    pipelineText: JSON.stringify(DEFAULT_MONGO_PIPELINE, null, 2),
  };
}

export function draftFromDefinition(definition: SavedViewDefinition): ViewDefinitionDraft {
  const engine: ViewEngine =
    definition.kind === "sql-table" || definition.kind === "sql-query" ? "postgres" : "mongodb";
  const base = defaultViewDraft(engine);
  return {
    kind: definition.kind,
    definitionText:
      definition.kind === "sql-table" || definition.kind === "mongo-find"
        ? JSON.stringify(definition, null, 2)
        : base.definitionText,
    sqlText: definition.sql ?? base.sqlText,
    db: definition.db ?? base.db,
    collection: definition.collection ?? base.collection,
    pipelineText:
      definition.kind === "mongo-aggregate" && definition.pipeline
        ? JSON.stringify(definition.pipeline, null, 2)
        : base.pipelineText,
  };
}

export function kindMatchesEngine(engine: ViewEngine, kind: string): boolean {
  return (VIEW_KINDS_BY_ENGINE[engine] as readonly string[]).includes(kind);
}

export type ParseViewDraftResult = { definition: unknown; params: unknown } | { issues: string[] };

function composeDefinition(draft: ViewDefinitionDraft, issues: string[]): unknown {
  if (draft.kind === "sql-query") {
    if (!draft.sqlText.trim()) {
      issues.push("SQL: enter a SQL statement");
      return null;
    }
    return { kind: "sql-query", sql: draft.sqlText };
  }
  if (draft.kind === "mongo-aggregate") {
    const db = draft.db.trim();
    const collection = draft.collection.trim();
    if (!db || !collection) {
      issues.push("Aggregate view needs both db and collection.");
      return null;
    }
    try {
      const pipeline = JSON.parse(draft.pipelineText);
      if (!Array.isArray(pipeline) || pipeline.length === 0) {
        issues.push("Pipeline: must be a non-empty JSON array of stages");
        return null;
      }
      return { kind: "mongo-aggregate", db, collection, pipeline };
    } catch (err) {
      issues.push(`Pipeline: ${errorMessage(err, "Invalid JSON")}`);
      return null;
    }
  }
  try {
    const parsed = JSON.parse(draft.definitionText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      issues.push("Definition: must be a JSON object");
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.kind === "string" && obj.kind !== draft.kind) {
      issues.push(`Definition: kind "${obj.kind}" does not match the selected kind "${draft.kind}".`);
      return null;
    }
    return { ...obj, kind: draft.kind };
  } catch (err) {
    issues.push(`Definition: ${errorMessage(err, "Invalid JSON")}`);
    return null;
  }
}

/** Compose the kind-specific editor fields and params JSON into a submit-ready draft. */
export function parseViewDraft(draft: ViewDefinitionDraft, paramsText: string): ParseViewDraftResult {
  const issues: string[] = [];
  const definition = composeDefinition(draft, issues);
  let params: unknown;
  try {
    params = paramsText.trim() ? JSON.parse(paramsText) : [];
  } catch (err) {
    issues.push(`Parameters: ${errorMessage(err, "Invalid JSON")}`);
  }
  if (issues.length > 0 || definition === null) {
    return { issues: issues.length > 0 ? issues : ["Definition: invalid view definition"] };
  }
  return { definition, params };
}

/** schema.table, db.collection, or "sql-query" the template reads. */
export function viewTarget(definition: SavedViewDefinition): string {
  if (definition.kind === "sql-query") return "sql-query";
  if (definition.kind === "sql-table") return `${definition.schema ?? "public"}.${definition.table ?? "?"}`;
  if (definition.kind === "mongo-aggregate" && !definition.collection) return definition.db ?? "pipeline";
  return `${definition.db ?? "?"}.${definition.collection ?? "?"}`;
}
