// Workspace manager (spec §9.1, §12.1). Credentials encrypted at rest, never logged,
// never returned raw to clients (GET detail is redacted). Decrypted URIs are cached
// per workspace so requests don't re-run scrypt on every call; the cache and the
// engine connection pools are invalidated on update/delete/rotation.
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.js";
import type { WorkspaceRow, Engine, WorkspacePublic, SslMode } from "@querydeck/types";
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

export function createWorkspace(
  db: Db,
  input: {
    name: string;
    engine: Engine;
    environment?: "dev" | "staging" | "prod";
    connectionUri?: string;
    replicaUri?: string;
    ssl?: SslMode;
  },
): WorkspacePublic {
  const id = randomUUID();
  const trimmedUri = input.connectionUri?.trim();
  const trimmedReplica = input.replicaUri?.trim();
  if (trimmedUri) assertValidConnectionUri(trimmedUri);
  if (trimmedReplica) assertValidConnectionUri(trimmedReplica);
  const passphrase = getPassphrase();
  const enc = trimmedUri ? encryptSecret(trimmedUri, passphrase) : null;
  const replicaEnc = trimmedReplica ? encryptSecret(trimmedReplica, passphrase) : null;
  db.prepare(
    `INSERT INTO workspaces (id, name, engine, environment, connection_uri_enc, replica_uri_enc, ssl_mode)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, input.name.trim(), input.engine, input.environment ?? "dev", enc, replicaEnc, input.ssl ?? "prefer");
  return toPublic(db.prepare(`SELECT * FROM workspaces WHERE id = ?`).get(id) as unknown as WorkspaceRow);
}

export function listWorkspacesPublic(db: Db): WorkspacePublic[] {
  return listWorkspaces(db).map(toPublic);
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
  const enc =
    input.connectionUri !== undefined
      ? trimmedUri
        ? encryptSecret(trimmedUri, passphrase)
        : null
      : w.connection_uri_enc;
  const replicaEnc =
    input.replicaUri !== undefined
      ? trimmedReplica
        ? encryptSecret(trimmedReplica, passphrase)
        : null
      : w.replica_uri_enc;
  const ssl = input.ssl ?? w.ssl_mode;
  const environment = input.environment ?? w.environment;
  db.prepare(
    `UPDATE workspaces SET name = ?, environment = ?, connection_uri_enc = ?, replica_uri_enc = ?, ssl_mode = ? WHERE id = ?`,
  ).run(name, environment, enc, replicaEnc, ssl, id);
  // URI or SSL changed → pooled clients must not keep using the old config/credentials.
  if (enc !== w.connection_uri_enc || ssl !== w.ssl_mode || replicaEnc !== w.replica_uri_enc) {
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
  field: "connection_uri_enc" | "replica_uri_enc",
): string {
  const cacheKey = field === "connection_uri_enc" ? workspaceId : `${workspaceId}:replica`;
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
    throw new QueryDeckError(
      `failed to decrypt workspace "${workspaceName}" ${field === "replica_uri_enc" ? "replica " : ""}connection URI — encryption key mismatch`,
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
  if (!w?.connection_uri_enc) return null;
  return decryptStoredUri(db, w as WorkspaceRow & { connection_uri_enc: string });
}

export function getReplicaUri(db: Db, workspaceId: string): string | null {
  const w = getWorkspace(db, workspaceId);
  if (!w?.replica_uri_enc) return null;
  return decryptStoredField(db, w.id, w.name, w.replica_uri_enc, "replica_uri_enc");
}

/** Resolve workspace + engine + decrypted URI for an engine service (uniform errors). */
export function resolveWorkspaceForEngine(
  db: Db,
  workspaceId: string,
  engine: Engine,
  target: "primary" | "replica" = "primary",
): { w: WorkspaceRow; uri: string; ssl: SslMode } {
  const w = getWorkspace(db, workspaceId);
  if (!w) throw new QueryDeckError(`workspace ${workspaceId} not found`, "WORKSPACE_NOT_FOUND", 404);
  if (w.engine !== engine)
    throw new QueryDeckError(`workspace is ${w.engine}, endpoint needs ${engine}`, "ENGINE_MISMATCH", 400);
  if (target === "replica") {
    if (!w.replica_uri_enc) {
      throw new QueryDeckError(
        `workspace "${w.name}" has no read-replica URI — configure one or use the primary target`,
        "REPLICA_NOT_CONFIGURED",
        409,
      );
    }
    return { w, uri: decryptStoredField(db, w.id, w.name, w.replica_uri_enc, "replica_uri_enc"), ssl: w.ssl_mode };
  }
  const uri = w.connection_uri_enc ? decryptStoredUri(db, w as WorkspaceRow & { connection_uri_enc: string }) : null;
  if (!uri) throw new QueryDeckError("workspace has no saved URI — update it first", "NO_URI", 400);
  return { w, uri, ssl: w.ssl_mode };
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
  const rows = listWorkspaces(db).filter((w) => !!w.connection_uri_enc || !!w.replica_uri_enc);
  const decrypt = (enc: string, label: string): string => {
    const value =
      tryDecrypt(enc, old) ?? (previous ? tryDecrypt(enc, previous) : null) ?? tryDecrypt(enc, DEV_PASSPHRASE);
    if (value === null) {
      throw new QueryDeckError(`${label} cannot be decrypted with the current key`, "DECRYPT_FAILED", 500);
    }
    return value;
  };
  const uris = new Map<string, { primary: string | null; replica: string | null }>();
  for (const w of rows) {
    uris.set(w.id, {
      primary: w.connection_uri_enc ? decrypt(w.connection_uri_enc, `workspace "${w.name}"`) : null,
      replica: w.replica_uri_enc ? decrypt(w.replica_uri_enc, `workspace "${w.name}"`) : null,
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
    for (const [id, { primary, replica }] of uris) {
      db.prepare(`UPDATE workspaces SET connection_uri_enc = ?, replica_uri_enc = ? WHERE id = ?`).run(
        primary ? encryptSecret(primary, newPassphrase) : null,
        replica ? encryptSecret(replica, newPassphrase) : null,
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
