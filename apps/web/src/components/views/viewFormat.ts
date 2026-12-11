import type { SavedViewDefinition, SavedViewParam } from "@querydeck/types";

export function defaultDefinition(engine: "postgres" | "mongodb"): SavedViewDefinition {
  return engine === "postgres"
    ? { kind: "sql-table", schema: "public", table: "users", where: { id: ":id" }, limit: 100 }
    : { kind: "mongo-find", db: "app", collection: "users", filter: { _id: ":id" }, limit: 100 };
}

export function defaultParams(): SavedViewParam[] {
  return [{ name: "id", type: "string", required: true }];
}

/** schema.table or db.collection the template reads. */
export function viewTarget(definition: SavedViewDefinition): string {
  if (definition.kind === "sql-table") return `${definition.schema ?? "public"}.${definition.table ?? "?"}`;
  if (definition.kind === "mongo-aggregate" && !definition.collection) return definition.db ?? "pipeline";
  return `${definition.db ?? "?"}.${definition.collection ?? "?"}`;
}
