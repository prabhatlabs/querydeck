// Workspace manager (spec §9.1, §12.1). Credentials encrypted at rest, never logged,
// never returned raw to clients (GET detail is redacted). Decrypted URIs are cached
// per workspace so requests don't re-run scrypt on every call; the cache and the
// engine connection pools are invalidated on update/delete/rotation.
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.js";
import type { WorkspaceRow, Engine, WorkspacePublic, SslMode, TlsConfig, TlsInput } from "@querydeck/types";
import { QueryDeckError, errorMessage } from "../errors.js";
import { encryptSecret, decryptSecret } from "../crypto/credentials.js";
import { resolvePassphrase, DEV_PASSPHRASE, readPreviousPassphrase, saveLocalPassphrase } from "../crypto/localKey.js";
import { invalidateWorkspaceConnections } from "../connections/cache.js";
import { parseConnectionUri } from "../connections/uri.js";

function getPassphrase(): string {
  // Env override → app-managed key file (~/.querydeck/key.json, created on first use) → dev fallback.
  return resolvePassphrase();
}

/** Decrypt or null — GCM auth failure means the blob was encrypted with a different passphrase. */
function tryDecrypt(blobB64: string, passphrase: string): string | null {
  try {
    return decryptSecret(blobB64, passphrase);
  } catch {
    return null;
  }
}

function toPublic(w: WorkspaceRow): WorkspacePublic {
  return { id: w.id, name: w.name, engine: w.engine, environment: w.environment, created_at: w.created_at };
}

/** Validate a connection URI with the shared parser (supports multi-host URIs). */
export function assertValidConnectionUri(uri: string): void {
  try {
    parseConnectionUri(uri);
  } catch (err) {
    throw new QueryDeckError(errorMessage(err), "INVALID_URI", 400);
  }
}

// Session-only credentials ("don't save credentials"): kept in process memory, never
// written to SQLite, lost on restart. Keyed by workspace id (+ ":replica" / ":tls").
const sessionCredentials = new Map<string, string>();
const sessionKey = (workspaceId: string, field: "primary" | "replica" | "tls") =>
  field === "primary" ? workspaceId : `${workspaceId}:${field}`;

export function hasSessionCredentials(workspaceId: string, field: "primary" | "replica" = "primary"): boolean {
  return sessionCredentials.has(sessionKey(workspaceId, field));
}

const TLS_FIELDS = ["caCert", "clientCert", "clientKey"] as const;

/** Apply a partial TLS update (undefined keeps, null clears, PEM text replaces). Null when nothing remains. */
function applyTlsPatch(current: TlsConfig | null, patch: TlsInput): TlsConfig | null {
  const next: TlsConfig = { ...(current ?? {}) };
  for (const field of TLS_FIELDS) {
    const value = patch[field];
    if (value === undefined) continue;
    const pem = value?.trim() ?? "";
    if (!pem) {
      delete next[field];
      continue;
    }
    if (!/-----BEGIN [A-Z0-9 ]+-----/.test(pem)) {
      throw new QueryDeckError(`${field} must be PEM text (-----BEGIN ... -----)`, "INVALID_TLS", 400);
    }
    next[field] = pem;
  }
  if (!!next.clientCert !== !!next.clientKey) {
    throw new QueryDeckError("a client certificate and client key must be provided together", "INVALID_TLS", 400);
  }
  return Object.keys(next).length > 0 ? next : null;
}

function readTlsConfig(db: Db, w: WorkspaceRow): TlsConfig | null {
  const session = sessionCredentials.get(sessionKey(w.id, "tls"));
  if (session) return JSON.parse(session) as TlsConfig;
  if (!w.tls_config_enc) return null;
  return JSON.parse(decryptStoredField(db, w.id, w.name, w.tls_config_enc, "tls_config_enc")) as TlsConfig;
}

/** TLS material for a workspace (session memory or encrypted); null when none is configured. */
export function getTlsConfig(db: Db, workspaceId: string): TlsConfig | null {
  const w = getWorkspace(db, workspaceId);
  return w ? readTlsConfig(db, w) : null;
}

/** TLS as it would be after a save with `patch` applied, for testing unsaved edits. */
export function previewTlsConfig(db: Db, workspaceId: string, patch: TlsInput | undefined): TlsConfig | null {
  const current = getTlsConfig(db, workspaceId);
  return patch ? applyTlsPatch(current, patch) : current;
}

/** TLS for a connection test before the workspace exists. */
export function tlsFromInput(input: TlsInput | undefined): TlsConfig | null {
  return input ? applyTlsPatch(null, input) : null;
}

export function createWorkspace(
  db: Db,
  input: {
    name: string;
    engine: Engine;
    environment?: "dev" | "staging" | "prod";
    connectionUri?: string;
    replicaUri?: string;
    ssl?: SslMode;
    tls?: TlsInput;
    persistCredentials?: boolean;
    connectTimeoutMs?: number | null;
  },
): WorkspacePublic {
  const id = randomUUID();
  const trimmedUri = input.connectionUri?.trim();
  const trimmedReplica = input.replicaUri?.trim();
  if (trimmedUri) assertValidConnectionUri(trimmedUri);
  if (trimmedReplica) assertValidConnectionUri(trimmedReplica);
  const tls = input.tls ? applyTlsPatch(null, input.tls) : null;
  const persist = input.persistCredentials !== false;
  const passphrase = getPassphrase();
  const enc = trimmedUri && persist ? encryptSecret(trimmedUri, passphrase) : null;
  const replicaEnc = trimmedReplica && persist ? encryptSecret(trimmedReplica, passphrase) : null;
  const tlsEnc = tls && persist ? encryptSecret(JSON.stringify(tls), passphrase) : null;
  if (!persist) {
    if (trimmedUri) sessionCredentials.set(sessionKey(id, "primary"), trimmedUri);
    if (trimmedReplica) sessionCredentials.set(sessionKey(id, "replica"), trimmedReplica);
    if (tls) sessionCredentials.set(sessionKey(id, "tls"), JSON.stringify(tls));
  }
  db.prepare(
    `INSERT INTO workspaces (id, name, engine, environment, connection_uri_enc, replica_uri_enc, tls_config_enc, ssl_mode, connect_timeout_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.name.trim(),
    input.engine,
    input.environment ?? "dev",
    enc,
    replicaEnc,
    tlsEnc,
    input.ssl ?? "prefer",
    input.connectTimeoutMs ?? null,
  );
  return toPublic(db.prepare(`SELECT * FROM workspaces WHERE id = ?`).get(id) as unknown as WorkspaceRow);
}

export function listWorkspacesPublic(db: Db): WorkspacePublic[] {
  return listWorkspaces(db).map(toPublic);
}

/**
 * Copy a workspace's connection settings (URI ciphertext, TLS material, SSL mode,
 * timeouts) under a new name. Agent bindings, policies and saved views are NOT
 * copied: the duplicate starts unbound, exactly like a freshly created workspace.
 */
export function duplicateWorkspace(db: Db, id: string, name?: string): WorkspacePublic {
  const w = requireWorkspace(db, id);
  const newId = randomUUID();
  const label = (name?.trim() || `${w.name} (copy)`).slice(0, 200);
  db.prepare(
    `INSERT INTO workspaces (id, name, engine, environment, connection_uri_enc, replica_uri_enc, tls_config_enc, ssl_mode, connect_timeout_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId,
    label,
    w.engine,
    w.environment,
    w.connection_uri_enc,
    w.replica_uri_enc,
    w.tls_config_enc,
    w.ssl_mode,
    w.connect_timeout_ms,
  );
  // Session-only credentials are process memory: copy them so the duplicate works
  // until restart, like the source.
  for (const field of ["primary", "replica", "tls"] as const) {
    const value = sessionCredentials.get(sessionKey(id, field));
    if (value !== undefined) sessionCredentials.set(sessionKey(newId, field), value);
  }
  return toPublic(getWorkspace(db, newId)!);
}

export function listWorkspaces(db: Db): WorkspaceRow[] {
  return db.prepare(`SELECT * FROM workspaces ORDER BY created_at DESC`).all() as unknown as WorkspaceRow[];
}

export function getWorkspace(db: Db, id: string): WorkspaceRow | null {
  return (db.prepare(`SELECT * FROM workspaces WHERE id = ?`).get(id) as unknown as WorkspaceRow) ?? null;
}

/** Get a workspace or throw the standard 404 (controllers share this check). */
export function requireWorkspace(db: Db, id: string): WorkspaceRow {
  const w = getWorkspace(db, id);
  if (!w) throw new QueryDeckError(`workspace ${id} not found`, "WORKSPACE_NOT_FOUND", 404);
  return w;
}

// Decrypted-URI cache: keyed by workspace id (+":replica"), validated against the stored
// ciphertext so any re-encryption (update/rotation) misses the cache automatically.
const uriCache = new Map<string, { enc: string; uri: string }>();

export function updateWorkspace(
  db: Db,
  id: string,
  input: {
    name?: string;
    environment?: "dev" | "staging" | "prod";
    connectionUri?: string;
    replicaUri?: string;
    ssl?: SslMode;
    tls?: TlsInput;
    persistCredentials?: boolean;
    connectTimeoutMs?: number | null;
  },
): WorkspacePublic | null {
  const w = getWorkspace(db, id);
  if (!w) return null;
  const name = input.name?.trim() ? input.name.trim() : w.name;
  const trimmedUri = input.connectionUri?.trim();
  const trimmedReplica = input.replicaUri?.trim();
  if (input.connectionUri !== undefined && trimmedUri) assertValidConnectionUri(trimmedUri);
  if (input.replicaUri !== undefined && trimmedReplica) assertValidConnectionUri(trimmedReplica);
  const passphrase = getPassphrase();
  const persist = input.persistCredentials;

  // Resolve the primary credential storage mode. `persistCredentials: false` moves the
  // URI to process memory only; `true` writes it encrypted and clears any session copy.
  // When the flag is omitted (e.g. only the URI changed), keep the workspace's existing
  // storage mode so a session-only workspace never becomes persisted by accident.
  let enc = w.connection_uri_enc;
  let sessionPrimary = sessionCredentials.get(sessionKey(id, "primary"));
  const existingSessionReplica = sessionCredentials.get(sessionKey(id, "replica"));
  const sessionOnly =
    (sessionPrimary !== undefined && !w.connection_uri_enc) ||
    (existingSessionReplica !== undefined && !w.replica_uri_enc);
  const storeInSession = persist === false || (persist === undefined && sessionOnly);
  if (input.connectionUri !== undefined) {
    if (!trimmedUri) {
      enc = null;
      sessionPrimary = undefined;
    } else if (storeInSession) {
      enc = null;
      sessionPrimary = trimmedUri;
    } else {
      enc = encryptSecret(trimmedUri, passphrase);
      sessionPrimary = undefined;
    }
  } else if (persist === false && enc) {
    // Move existing saved credentials into memory only.
    const decrypted = tryDecrypt(enc, passphrase);
    if (decrypted === null) {
      throw new QueryDeckError(
        `cannot move credentials for workspace "${w.name}" to session memory — decryption failed`,
        "DECRYPT_FAILED",
        500,
      );
    }
    sessionPrimary = decrypted;
    enc = null;
  } else if (persist === true && !enc && sessionPrimary) {
    enc = encryptSecret(sessionPrimary, passphrase);
    sessionPrimary = undefined;
  }

  let replicaEnc = w.replica_uri_enc;
  let sessionReplica = existingSessionReplica;
  if (input.replicaUri !== undefined) {
    if (!trimmedReplica) {
      replicaEnc = null;
      sessionReplica = undefined;
    } else if (storeInSession) {
      replicaEnc = null;
      sessionReplica = trimmedReplica;
    } else {
      replicaEnc = encryptSecret(trimmedReplica, passphrase);
      sessionReplica = undefined;
    }
  } else if (persist === false && replicaEnc) {
    const decrypted = tryDecrypt(replicaEnc, passphrase);
    if (decrypted === null) {
      throw new QueryDeckError(
        `cannot move replica credentials for workspace "${w.name}" to session memory — decryption failed`,
        "DECRYPT_FAILED",
        500,
      );
    }
    sessionReplica = decrypted;
    replicaEnc = null;
  } else if (persist === true && !replicaEnc && sessionReplica) {
    replicaEnc = encryptSecret(sessionReplica, passphrase);
    sessionReplica = undefined;
  }

  if (sessionPrimary !== undefined) sessionCredentials.set(sessionKey(id, "primary"), sessionPrimary);
  else sessionCredentials.delete(sessionKey(id, "primary"));
  if (sessionReplica !== undefined) sessionCredentials.set(sessionKey(id, "replica"), sessionReplica);
  else sessionCredentials.delete(sessionKey(id, "replica"));

  // TLS material follows the same storage rule as the URI: encrypted, or session memory only.
  let tlsEnc = w.tls_config_enc;
  let tlsChanged = false;
  if (input.tls !== undefined || persist !== undefined) {
    const current = readTlsConfig(db, w);
    const next = input.tls !== undefined ? applyTlsPatch(current, input.tls) : current;
    tlsChanged = input.tls !== undefined && JSON.stringify(next) !== JSON.stringify(current);
    sessionCredentials.delete(sessionKey(id, "tls"));
    tlsEnc = null;
    if (next && storeInSession) sessionCredentials.set(sessionKey(id, "tls"), JSON.stringify(next));
    else if (next) tlsEnc = encryptSecret(JSON.stringify(next), passphrase);
  }

  const ssl = input.ssl ?? w.ssl_mode;
  const environment = input.environment ?? w.environment;
  const connectTimeoutMs =
    input.connectTimeoutMs !== undefined ? input.connectTimeoutMs : (w.connect_timeout_ms ?? null);
  db.prepare(
    `UPDATE workspaces SET name = ?, environment = ?, connection_uri_enc = ?, replica_uri_enc = ?, tls_config_enc = ?, ssl_mode = ?, connect_timeout_ms = ? WHERE id = ?`,
  ).run(name, environment, enc, replicaEnc, tlsEnc, ssl, connectTimeoutMs, id);
  // URI, TLS, timeout or SSL changed → pooled clients must not keep using the old config/credentials.
  if (
    enc !== w.connection_uri_enc ||
    ssl !== w.ssl_mode ||
    replicaEnc !== w.replica_uri_enc ||
    tlsChanged ||
    connectTimeoutMs !== (w.connect_timeout_ms ?? null)
  ) {
    uriCache.delete(id);
    invalidateWorkspaceConnections(id);
  }
  return toPublic(getWorkspace(db, id)!);
}

export function deleteWorkspace(db: Db, id: string): boolean {
  // FK cascades remove agent bindings, policies, policy versions, elevation grants,
  // saved views and schema layouts. FK-less audit tables (query_log, policy_alerts)
  // intentionally keep their rows.
  const changes = Number(db.prepare(`DELETE FROM workspaces WHERE id = ?`).run(id).changes);
  if (changes > 0) {
    uriCache.delete(id);
    sessionCredentials.delete(sessionKey(id, "primary"));
    sessionCredentials.delete(sessionKey(id, "replica"));
    sessionCredentials.delete(sessionKey(id, "tls"));
    invalidateWorkspaceConnections(id);
  }
  return changes > 0;
}

/** Decrypt (with cache + legacy self-heal) for a row the caller already loaded. */
function decryptStoredField(
  db: Db,
  workspaceId: string,
  workspaceName: string,
  enc: string,
  field: "connection_uri_enc" | "replica_uri_enc" | "tls_config_enc",
): string {
  const cacheKey =
    field === "connection_uri_enc" ? workspaceId : `${workspaceId}:${field === "replica_uri_enc" ? "replica" : "tls"}`;
  const cached = uriCache.get(cacheKey);
  if (cached && cached.enc === enc) return cached.uri;

  const passphrase = getPassphrase();
  let uri = tryDecrypt(enc, passphrase);
  if (uri === null) {
    // Rotation keeps the previous passphrase until re-encryption commits; try it next.
    const previous = readPreviousPassphrase();
    if (previous) uri = tryDecrypt(enc, previous);
  }
  if (uri === null) {
    // Legacy rows created before the key file existed are dev-passphrase encrypted —
    // self-heal: decrypt with the dev passphrase and re-encrypt under the current key.
    uri = tryDecrypt(enc, DEV_PASSPHRASE);
    if (uri !== null) {
      db.prepare(`UPDATE workspaces SET ${field} = ? WHERE id = ?`).run(encryptSecret(uri, passphrase), workspaceId);
      console.log(JSON.stringify({ msg: "workspace_encryption_migrated", workspace_id: workspaceId, field }));
    }
  }
  if (uri === null) {
    const label =
      field === "replica_uri_enc" ? "replica connection URI" : field === "tls_config_enc" ? "TLS configuration" : "connection URI";
    throw new QueryDeckError(
      `failed to decrypt workspace "${workspaceName}" ${label} — encryption key mismatch`,
      "DECRYPT_FAILED",
      500,
    );
  }
  uriCache.set(cacheKey, { enc, uri });
  return uri;
}

function decryptStoredUri(db: Db, w: WorkspaceRow & { connection_uri_enc: string }): string {
  return decryptStoredField(db, w.id, w.name, w.connection_uri_enc, "connection_uri_enc");
}

export function getConnectionUri(db: Db, workspaceId: string): string | null {
  const w = getWorkspace(db, workspaceId);
  if (!w) return null;
  const session = sessionCredentials.get(sessionKey(workspaceId, "primary"));
  if (session) return session;
  if (!w.connection_uri_enc) return null;
  return decryptStoredUri(db, w as WorkspaceRow & { connection_uri_enc: string });
}

export function getReplicaUri(db: Db, workspaceId: string): string | null {
  const w = getWorkspace(db, workspaceId);
  if (!w) return null;
  const session = sessionCredentials.get(sessionKey(workspaceId, "replica"));
  if (session) return session;
  if (!w.replica_uri_enc) return null;
  return decryptStoredField(db, w.id, w.name, w.replica_uri_enc, "replica_uri_enc");
}

/** Resolve workspace + engine + decrypted URI for an engine service (uniform errors). */
export function resolveWorkspaceForEngine(
  db: Db,
  workspaceId: string,
  engine: Engine,
  target: "primary" | "replica" = "primary",
): { w: WorkspaceRow; uri: string; ssl: SslMode; connectTimeoutMs: number | null; tls: TlsConfig | null } {
  const w = getWorkspace(db, workspaceId);
  if (!w) throw new QueryDeckError(`workspace ${workspaceId} not found`, "WORKSPACE_NOT_FOUND", 404);
  if (w.engine !== engine)
    throw new QueryDeckError(`workspace is ${w.engine}, endpoint needs ${engine}`, "ENGINE_MISMATCH", 400);
  const connectTimeoutMs = w.connect_timeout_ms ?? null;
  const tls = readTlsConfig(db, w);
  if (target === "replica") {
    const session = sessionCredentials.get(sessionKey(workspaceId, "replica"));
    if (session) return { w, uri: session, ssl: w.ssl_mode, connectTimeoutMs, tls };
    if (!w.replica_uri_enc) {
      throw new QueryDeckError(
        `workspace "${w.name}" has no read-replica URI — configure one or use the primary target`,
        "REPLICA_NOT_CONFIGURED",
        409,
      );
    }
    return {
      w,
      uri: decryptStoredField(db, w.id, w.name, w.replica_uri_enc, "replica_uri_enc"),
      ssl: w.ssl_mode,
      connectTimeoutMs,
      tls,
    };
  }
  const session = sessionCredentials.get(sessionKey(workspaceId, "primary"));
  if (session) return { w, uri: session, ssl: w.ssl_mode, connectTimeoutMs, tls };
  const uri = w.connection_uri_enc ? decryptStoredUri(db, w as WorkspaceRow & { connection_uri_enc: string }) : null;
  if (!uri) {
    throw new QueryDeckError(
      "workspace has no saved connection string — edit the workspace and enter it (session-only credentials expire on restart)",
      "NO_URI",
      400,
    );
  }
  return { w, uri, ssl: w.ssl_mode, connectTimeoutMs, tls };
}

/**
 * Re-encrypt every saved connection URI under a new passphrase. Two-phase key file:
 * the previous passphrase is retained until the DB transaction commits, so a failure
 * (or crash mid-rotation) can never lock the user out of their credentials.
 */
export function rotateWorkspacePassphrase(db: Db, newPassphrase: string): { count: number } {
  if (process.env.QUERYDECK_PASSPHRASE) {
    throw new QueryDeckError(
      "encryption key is managed by QUERYDECK_PASSPHRASE — unset the env var to manage it from Settings",
      "ENV_MANAGED_KEY",
      409,
    );
  }
  const old = getPassphrase();
  const previous = readPreviousPassphrase();
  const rows = listWorkspaces(db).filter((w) => !!w.connection_uri_enc || !!w.replica_uri_enc || !!w.tls_config_enc);
  const decrypt = (enc: string, label: string): string => {
    const value =
      tryDecrypt(enc, old) ?? (previous ? tryDecrypt(enc, previous) : null) ?? tryDecrypt(enc, DEV_PASSPHRASE);
    if (value === null) {
      throw new QueryDeckError(`${label} cannot be decrypted with the current key`, "DECRYPT_FAILED", 500);
    }
    return value;
  };
  const uris = new Map<string, { primary: string | null; replica: string | null; tls: string | null }>();
  for (const w of rows) {
    uris.set(w.id, {
      primary: w.connection_uri_enc ? decrypt(w.connection_uri_enc, `workspace "${w.name}"`) : null,
      replica: w.replica_uri_enc ? decrypt(w.replica_uri_enc, `workspace "${w.name}"`) : null,
      tls: w.tls_config_enc ? decrypt(w.tls_config_enc, `workspace "${w.name}" TLS configuration`) : null,
    });
  }
  // Agent tokens share the local key — re-encrypt them in the same transaction.
  const agentRows = db.prepare(`SELECT id, token_enc FROM agents WHERE token_enc IS NOT NULL`).all() as {
    id: string;
    token_enc: string;
  }[];
  const agentTokens = new Map<string, string>();
  for (const agent of agentRows) {
    agentTokens.set(agent.id, decrypt(agent.token_enc, `agent "${agent.id}" token`));
  }
  // Phase 1: new key active, old key retained as fallback for readers.
  saveLocalPassphrase(newPassphrase, old);
  db.exec("BEGIN");
  try {
    for (const [id, { primary, replica, tls }] of uris) {
      db.prepare(`UPDATE workspaces SET connection_uri_enc = ?, replica_uri_enc = ?, tls_config_enc = ? WHERE id = ?`).run(
        primary ? encryptSecret(primary, newPassphrase) : null,
        replica ? encryptSecret(replica, newPassphrase) : null,
        tls ? encryptSecret(tls, newPassphrase) : null,
        id,
      );
    }
    for (const [id, token] of agentTokens) {
      db.prepare(`UPDATE agents SET token_enc = ? WHERE id = ?`).run(encryptSecret(token, newPassphrase), id);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    // Restore the old key so the untouched ciphertexts remain readable.
    saveLocalPassphrase(old, previous ?? undefined);
    throw err;
  }
  // Phase 2: commit succeeded — drop the fallback and invalidate cached plaintexts.
  saveLocalPassphrase(newPassphrase);
  uriCache.clear();
  return { count: uris.size };
}

/** Credential-free URI for display: password replaced, everything else intact. */
export function redactUri(uri: string): string {
  return uri.replace(/(\/\/[^/@]*:)[^@/]+@/, "$1***@");
}
