import type { SavedViewDefinition, SavedViewParam } from "@querydeck/types";
import { errorMessage } from "../../lib/valueUtils";

export function defaultDefinition(engine: "postgres" | "mongodb"): SavedViewDefinition {
  return engine === "postgres"
    ? { kind: "sql-table", schema: "public", table: "users", where: { id: ":id" }, limit: 100 }
    : { kind: "mongo-find", db: "app", collection: "users", filter: { _id: ":id" }, limit: 100 };
}

export function defaultParams(): SavedViewParam[] {
  return [{ name: "id", type: "string", required: true }];
}

export function kindMatchesEngine(engine: "postgres" | "mongodb", kind: string): boolean {
  return engine === "postgres" ? kind === "sql-table" : kind.startsWith("mongo-");
}

export type ParseViewDraftResult = { definition: unknown; params: unknown } | { issues: string[] };

/** Parse the definition/params JSON editors shared by the create and edit forms. */
export function parseViewDraft(definitionText: string, paramsText: string): ParseViewDraftResult {
  let definition: unknown;
  let params: unknown;
  try {
    definition = JSON.parse(definitionText);
  } catch (err) {
    return { issues: [`Definition: ${errorMessage(err, "Invalid JSON")}`] };
  }
  try {
    params = paramsText.trim() ? JSON.parse(paramsText) : [];
  } catch (err) {
    return { issues: [`Parameters: ${errorMessage(err, "Invalid JSON")}`] };
  }
  return { definition, params };
}

/** schema.table or db.collection the template reads. */
export function viewTarget(definition: SavedViewDefinition): string {
  if (definition.kind === "sql-table") return `${definition.schema ?? "public"}.${definition.table ?? "?"}`;
  if (definition.kind === "mongo-aggregate" && !definition.collection) return definition.db ?? "pipeline";
  return `${definition.db ?? "?"}.${definition.collection ?? "?"}`;
}
