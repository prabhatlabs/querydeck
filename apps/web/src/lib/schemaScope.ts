// Schema canvas scope helpers. PostgreSQL canvases are scoped to a schema
// inside the connected database; MongoDB canvases are scoped to a database.

export type SchemaEngine = "postgres" | "mongodb";

/** Label for the scope selector control. */
export function schemaScopeLabel(engine: SchemaEngine): string {
  return engine === "postgres" ? "Schema" : "Database";
}

/**
 * The active canvas scope. An explicitly requested scope from the URL wins when
 * it exists; otherwise fall back to the canvas default: `public` for PostgreSQL
 * when present, else the first option for both engines.
 */
export function resolveSchemaScope(
  engine: SchemaEngine,
  requested: string | null | undefined,
  scopes: string[],
): string | null {
  if (scopes.length === 0) return null;
  if (requested && scopes.includes(requested)) return requested;
  if (engine === "postgres" && scopes.includes("public")) return "public";
  return scopes[0] ?? null;
}
