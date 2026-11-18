// Workspace controllers (spec §9.1, §12.1). Business logic lives here; routes only bind.
import type { Context } from "hono";
import {
  openDb, logQuery,
  createWorkspace, listWorkspacesPublic, getWorkspace, updateWorkspace, deleteWorkspace,
  getConnectionUri, redactUri, parseConnectionUri,
} from "@dbhub/core";
import { testPgConnection } from "@dbhub/sql";
import { testMongoConnection, pingMongoConnection } from "@dbhub/mongo";
import { CreateWorkspaceSchema, UpdateWorkspaceSchema } from "@dbhub/types/zod";
import type { SslMode } from "@dbhub/types";

const db = openDb();
const workspaceSchema = CreateWorkspaceSchema;

/** Credential-free first host[:port] of a connection URI, for UI display. */
function safeHost(uri: string): string | undefined {
  try {
    return parseConnectionUri(uri).host || undefined;
  } catch {
    return undefined;
  }
}

export async function listWorkspacesHandler(c: Context) {
  return c.json(listWorkspacesPublic(db));
}

export async function getWorkspaceHandler(c: Context) {
  const w = getWorkspace(db, c.req.param("id")!);
  if (!w) return c.json({ error: "workspace_not_found" }, 404);
  // Decrypt server-side; this endpoint is auth-gated and never logged.
  const uri = getConnectionUri(db, w.id);
  return c.json({ id: w.id, name: w.name, engine: w.engine, ssl_mode: w.ssl_mode, connection_uri: uri });
}

export async function createWorkspaceHandler(c: Context) {
  const body = await c.req.json().catch(() => null);
  const parsed = workspaceSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);
  const w = createWorkspace(db, parsed.data);
  logQuery(db, { actor_type: "human", actor_id: "local", workspace_id: w.id, operation: `create_workspace:${parsed.data.name}`, policy_decision: "n/a", status: "success", summary: parsed.data.engine });
  return c.json(w, 201);
}

export async function updateWorkspaceHandler(c: Context) {
  const body = await c.req.json().catch(() => null);
  const parsed = UpdateWorkspaceSchema.safeParse(body ?? {});
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);
  const w = updateWorkspace(db, c.req.param("id")!, { name: parsed.data.name, connectionUri: parsed.data.connectionUri, ssl: parsed.data.ssl });
  if (!w) return c.json({ error: "workspace_not_found" }, 404);
  return c.json(w);
}

export async function deleteWorkspaceHandler(c: Context) {
  const ok = deleteWorkspace(db, c.req.param("id")!);
  if (!ok) return c.json({ error: "workspace_not_found" }, 404);
  return c.json({ deleted: true });
}

export async function testWorkspaceHandler(c: Context) {
  const w = getWorkspace(db, c.req.param("id")!);
  if (!w) return c.json({ error: "workspace_not_found" }, 404);
  const body = await c.req.json().catch(() => ({}));
  const uri = body.connectionUri ?? getConnectionUri(db, w.id);
  if (!uri) return c.json({ ok: false, error: "no_connection_uri" });
  const ssl = body.ssl ?? (w.ssl_mode as SslMode);
  const mode = (ssl ?? w.ssl_mode) as SslMode;
  const result = w.engine === "postgres"
    ? await testPgConnection(uri, { ssl: mode as any })
    : await testMongoConnection(uri, { tls: mode === "require" });
  logQuery(db, { actor_type: "human", actor_id: "local", workspace_id: w.id, operation: `test_connection:${redactUri(uri)}`, policy_decision: "n/a", status: result.ok ? "success" : "failure", summary: result.ok ? "ok" : (result.error ?? "failed") });
  return c.json({ ...result, host: safeHost(uri) });
}

export async function pingWorkspaceHandler(c: Context) {
  const w = getWorkspace(db, c.req.param("id")!);
  if (!w) return c.json({ error: "workspace_not_found" }, 404);
  const uri = getConnectionUri(db, w.id);
  if (!uri) return c.json({ ok: false, error: "no_connection_uri" });
  const ssl = w.ssl_mode as SslMode;
  const result = w.engine === "postgres"
    ? await testPgConnection(uri, { ssl: ssl as any })
    : await pingMongoConnection(w.id, uri);
  return c.json({ ...result, host: safeHost(uri) });
}