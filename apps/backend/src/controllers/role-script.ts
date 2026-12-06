// Shared role-script response wrapper for the SQL and Mongo endpoints. Query parsing,
// workspace resolution and the response shape are identical; only the generator differs.
import type { Context } from "hono";
import { parseConnectionUri, resolveWorkspaceForEngine, type Db } from "@querydeck/core";
import type { Engine } from "@querydeck/types";
import { RoleScriptQuerySchema } from "@querydeck/types/zod";
import { parseQuery } from "../http.js";

export function roleScriptResponse(
  c: Context,
  db: Db,
  engine: Engine,
  fallbackDbName: string,
  build: (args: { mode: "read" | "write"; role: string; dbName: string; schema: string }) => string,
) {
  const q = parseQuery(c, RoleScriptQuerySchema);
  const { uri } = resolveWorkspaceForEngine(db, q.workspace, engine);
  const dbName = parseConnectionUri(uri).database || fallbackDbName;
  return c.json({ script: build({ mode: q.mode, role: q.role, dbName, schema: q.schema }) });
}
