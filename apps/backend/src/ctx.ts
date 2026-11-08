// Shared route context helpers: resolve + validate workspaces for engine slices.
import type { Context } from "hono";
import { openDb, getWorkspace, getConnectionUri } from "@dbhub/core";

const db = openDb();

export function needWorkspace(workspaceId: string | undefined, c: Context) {
  if (!workspaceId) { c.json({ error: "missing workspace" }, 400); return null; }
  const w = getWorkspace(db, workspaceId);
  if (!w) { c.json({ error: "workspace_not_found" }, 404); return null; }
  const uri = getConnectionUri(db, workspaceId);
  if (!uri) { c.json({ error: "no_connection_uri", note: "workspace has no saved URI — update it first" }, 400); return null; }
  return { w, uri };
}

export function needEngine(workspaceId: string | undefined, c: Context, engine: "postgres" | "mongodb") {
  const ctx = needWorkspace(workspaceId, c);
  if (!ctx) return null;
  if (ctx.w.engine !== engine) { c.json({ error: "engine_mismatch", message: `workspace is ${ctx.w.engine}, endpoint needs ${engine}` }, 400); return null; }
  return ctx;
}
