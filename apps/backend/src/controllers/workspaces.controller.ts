// Workspace controllers (spec §9.1, §12.1). Credentials are decrypted server-side and
// NEVER returned raw: the detail endpoint serves a redacted URI; edits keep the stored
// URI when connectionUri is omitted. Test/ping honor the workspace SSL mode; the ping
// uses the pooled client (no fresh connection per poll).
import type { Context } from "hono";
import {
  openDb,
  logQuery,
  HUMAN_ACTOR,
  QueryDeckError,
  createWorkspace,
  listWorkspacesPublic,
  getWorkspace,
  updateWorkspace,
  deleteWorkspace,
  getConnectionUri,
  redactUri,
  parseConnectionUri,
} from "@querydeck/core";
import { testPgConnection, pingPgConnection } from "@querydeck/sql";
import { testMongoConnection, pingMongoConnection } from "@querydeck/mongo";
import { CreateWorkspaceSchema, UpdateWorkspaceSchema, TestWorkspaceSchema } from "@querydeck/types/zod";
import type { WorkspaceDetail } from "@querydeck/types";
import { parseBody } from "../http.js";

const db = openDb();

/** Credential-free first host[:port] of a connection URI, for UI display. */
function safeHost(uri: string): string | undefined {
  try {
    return parseConnectionUri(uri).host || undefined;
  } catch {
    return undefined;
  }
}

function needWorkspace(id: string) {
  const w = getWorkspace(db, id);
  if (!w) throw new QueryDeckError(`workspace ${id} not found`, "WORKSPACE_NOT_FOUND", 404);
  return w;
}

export async function listWorkspacesHandler(c: Context) {
  return c.json(listWorkspacesPublic(db));
}

export async function getWorkspaceHandler(c: Context) {
  const w = needWorkspace(c.req.param("id")!);
  const uri = getConnectionUri(db, w.id);
  const detail: WorkspaceDetail = {
    id: w.id,
    name: w.name,
    engine: w.engine,
    ssl_mode: w.ssl_mode,
    connection_uri_redacted: uri ? redactUri(uri) : null,
    has_credentials: !!uri,
  };
  return c.json(detail);
}

export async function createWorkspaceHandler(c: Context) {
  const input = await parseBody(c, CreateWorkspaceSchema);
  const w = createWorkspace(db, input);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: w.id,
    operation: `create_workspace:${input.name}`,
    policy_decision: "n/a",
    status: "success",
    summary: input.engine,
  });
  return c.json(w, 201);
}

export async function updateWorkspaceHandler(c: Context) {
  const input = await parseBody(c, UpdateWorkspaceSchema);
  const w = updateWorkspace(db, c.req.param("id")!, input);
  if (!w) throw new QueryDeckError("workspace not found", "WORKSPACE_NOT_FOUND", 404);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: w.id,
    operation: `update_workspace:${w.name}`,
    policy_decision: "n/a",
    status: "success",
    summary: input.connectionUri !== undefined ? "connection updated" : "settings updated",
  });
  return c.json(w);
}

export async function deleteWorkspaceHandler(c: Context) {
  const w = needWorkspace(c.req.param("id")!);
  deleteWorkspace(db, w.id);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: w.id,
    operation: `delete_workspace:${w.name}`,
    policy_decision: "n/a",
    status: "success",
    summary: "bindings and policies removed",
  });
  return c.json({ deleted: true });
}

export async function testWorkspaceHandler(c: Context) {
  const w = needWorkspace(c.req.param("id")!);
  const body = await parseBody(c, TestWorkspaceSchema);
  const uri = body.connectionUri ?? getConnectionUri(db, w.id);
  if (!uri) return c.json({ ok: false, error: "no_connection_uri" });
  const ssl = body.ssl ?? w.ssl_mode;
  const result =
    w.engine === "postgres" ? await testPgConnection(uri, { ssl }) : await testMongoConnection(uri, { ssl });
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: w.id,
    operation: `test_connection:${redactUri(uri)}`,
    policy_decision: "n/a",
    status: result.ok ? "success" : "failure",
    summary: result.ok ? "ok" : result.error,
  });
  return c.json({ ...result, host: safeHost(uri) });
}

export async function pingWorkspaceHandler(c: Context) {
  const w = needWorkspace(c.req.param("id")!);
  const uri = getConnectionUri(db, w.id);
  if (!uri) return c.json({ ok: false, error: "no_connection_uri" });
  const result =
    w.engine === "postgres"
      ? await pingPgConnection(w.id, uri, w.ssl_mode)
      : await pingMongoConnection(w.id, uri, w.ssl_mode);
  return c.json({ ...result, host: safeHost(uri) });
}
