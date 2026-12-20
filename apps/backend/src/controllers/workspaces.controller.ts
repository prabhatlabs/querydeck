// Workspace controllers (spec §9.1, §12.1). Credentials are decrypted server-side.
// List and detail never return the raw URI (detail is redacted). The human session
// connection route is the only reveal, for the edit dialog — never log that value.
// Edits keep the stored URI when connectionUri is omitted. Test/ping honor the
// workspace SSL mode; the ping uses the pooled client (no fresh connection per poll).
import type { Context } from "hono";
import {
  openDb,
  logQuery,
  HUMAN_ACTOR,
  QueryDeckError,
  createWorkspace,
  listWorkspacesPublic,
  requireWorkspace,
  updateWorkspace,
  deleteWorkspace,
  duplicateWorkspace,
  getConnectionUri,
  hasSessionCredentials,
  redactUri,
  parseConnectionUri,
  getTlsConfig,
  previewTlsConfig,
  tlsFromInput,
} from "@querydeck/core";
import { testPgConnection, pingPgConnection } from "@querydeck/sql";
import { testMongoConnection, pingMongoConnection } from "@querydeck/mongo";
import {
  CreateWorkspaceSchema,
  DuplicateWorkspaceSchema,
  UpdateWorkspaceSchema,
  TestWorkspaceSchema,
  TestConnectionSchema,
} from "@querydeck/types/zod";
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

export async function listWorkspacesHandler(c: Context) {
  return c.json(listWorkspacesPublic(db));
}

export async function getWorkspaceHandler(c: Context) {
  const w = requireWorkspace(db, c.req.param("id")!);
  const uri = getConnectionUri(db, w.id);
  const tls = getTlsConfig(db, w.id);
  const detail: WorkspaceDetail = {
    id: w.id,
    name: w.name,
    engine: w.engine,
    environment: w.environment,
    ssl_mode: w.ssl_mode,
    connection_uri_redacted: uri ? redactUri(uri) : null,
    has_credentials: !!uri,
    session_credentials: !w.connection_uri_enc && hasSessionCredentials(w.id),
    has_replica: !!w.replica_uri_enc || hasSessionCredentials(w.id, "replica"),
    has_ca_cert: !!tls?.caCert,
    has_client_cert: !!tls?.clientCert,
    connect_timeout_ms: w.connect_timeout_ms ?? null,
  };
  return c.json(detail);
}

/** Stored connection URI for the signed-in human. Not logged. */
export async function getWorkspaceConnectionHandler(c: Context) {
  const w = requireWorkspace(db, c.req.param("id")!);
  return c.json({ connectionUri: getConnectionUri(db, w.id) });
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
  const w = requireWorkspace(db, c.req.param("id")!);
  deleteWorkspace(db, w.id);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: w.id,
    operation: `delete_workspace:${w.name}`,
    policy_decision: "n/a",
    status: "success",
    summary: "bindings, policies and saved views removed",
  });
  return c.json({ deleted: true });
}

export async function duplicateWorkspaceHandler(c: Context) {
  const source = requireWorkspace(db, c.req.param("id")!);
  const body = await parseBody(c, DuplicateWorkspaceSchema);
  const w = duplicateWorkspace(db, source.id, body.name);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: w.id,
    operation: `duplicate_workspace:${source.name}`,
    policy_decision: "n/a",
    status: "success",
    summary: `copy saved as ${w.name}`,
  });
  return c.json(w, 201);
}export async function testWorkspaceHandler(c: Context) {
  const w = requireWorkspace(db, c.req.param("id")!);
  const body = await parseBody(c, TestWorkspaceSchema);
  const uri = body.connectionUri ?? getConnectionUri(db, w.id);
  if (!uri) return c.json({ ok: false, error: "no_connection_uri" });
  const ssl = body.ssl ?? w.ssl_mode;
  const connectTimeoutMs = w.connect_timeout_ms ?? null;
  const tls = previewTlsConfig(db, w.id, body.tls);
  const result =
    w.engine === "postgres"
      ? await testPgConnection(uri, { ssl, connectTimeoutMs, tls })
      : await testMongoConnection(uri, { ssl, connectTimeoutMs, tls });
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
  const w = requireWorkspace(db, c.req.param("id")!);
  const uri = getConnectionUri(db, w.id);
  if (!uri) return c.json({ ok: false, error: "no_connection_uri" });
  const result =
    w.engine === "postgres"
      ? await pingPgConnection(w.id, uri, w.ssl_mode, w.connect_timeout_ms, getTlsConfig(db, w.id))
      : await pingMongoConnection(w.id, uri, w.ssl_mode, w.connect_timeout_ms, getTlsConfig(db, w.id));
  return c.json({ ...result, host: safeHost(uri) });
}

/** Test a connection URI before the workspace exists (create dialog). Nothing is stored or logged with the secret. */
export async function testNewWorkspaceHandler(c: Context) {
  const body = await parseBody(c, TestConnectionSchema);
  const result =
    body.engine === "postgres"
      ? await testPgConnection(body.connectionUri, { ssl: body.ssl, tls: tlsFromInput(body.tls) })
      : await testMongoConnection(body.connectionUri, { ssl: body.ssl, tls: tlsFromInput(body.tls) });
  return c.json({ ...result, host: safeHost(body.connectionUri) });
}
