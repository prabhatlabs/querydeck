// Workspace manager (spec §9.1, §12.1). Credentials encrypted at rest, never logged/returned.
import { randomUUID } from "node:crypto";
import { openDb } from "../db/client.js";
import type { WorkspaceRow as Workspace, Engine, WorkspacePublic, SslMode } from "@dbhub/types";
import { encryptSecret, decryptSecret } from "../crypto/credentials.js";
import { resolvePassphrase, DEV_PASSPHRASE, saveLocalPassphrase } from "../crypto/localKey.js";

export type { WorkspacePublic } from "@dbhub/types";

export function getPassphrase(): string {
  // Env override → app-managed key file (~/.dbhub/key.json, created on first use) → dev fallback.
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

function toPublic(w: Workspace): WorkspacePublic {
  return { id: w.id, name: w.name, engine: w.engine, created_at: w.created_at };
}

export function createWorkspace(db: ReturnType<typeof openDb>, input: { name: string; engine: Engine; connectionUri?: string; ssl?: SslMode }): WorkspacePublic {
  const id = randomUUID();
  const trimmedUri = input.connectionUri?.trim();
  const enc = trimmedUri ? encryptSecret(trimmedUri, getPassphrase()) : null;
  db.prepare(`INSERT INTO workspaces (id, name, engine, connection_uri_enc, ssl_mode) VALUES (?, ?, ?, ?, ?)`).run(id, input.name.trim(), input.engine, enc, input.ssl ?? "prefer");
  return toPublic(db.prepare(`SELECT * FROM workspaces WHERE id = ?`).get(id) as unknown as Workspace);
}

export function listWorkspacesPublic(db: ReturnType<typeof openDb>): WorkspacePublic[] {
  return (db.prepare(`SELECT * FROM workspaces ORDER BY created_at DESC`).all() as unknown as Workspace[]).map(toPublic);
}

export function listWorkspaces(db: ReturnType<typeof openDb>): Workspace[] {
  return db.prepare(`SELECT * FROM workspaces ORDER BY created_at DESC`).all() as unknown as Workspace[];
}

export function getWorkspace(db: ReturnType<typeof openDb>, id: string): Workspace | null {
  return (db.prepare(`SELECT * FROM workspaces WHERE id = ?`).get(id) as unknown as Workspace) ?? null;
}

export function updateWorkspace(db: ReturnType<typeof openDb>, id: string, input: { name?: string; connectionUri?: string; ssl?: SslMode }): WorkspacePublic | null {
  const w = getWorkspace(db, id);
  if (!w) return null;
  const name = input.name?.trim() ? input.name.trim() : w.name;
  const trimmedUri = input.connectionUri?.trim();
  const enc = input.connectionUri !== undefined
    ? (trimmedUri ? encryptSecret(trimmedUri, getPassphrase()) : null)
    : w.connection_uri_enc;
  const ssl = input.ssl ?? w.ssl_mode;
  db.prepare(`UPDATE workspaces SET name = ?, connection_uri_enc = ?, ssl_mode = ? WHERE id = ?`).run(name, enc, ssl, id);
  return toPublic(getWorkspace(db, id)!);
}

export function deleteWorkspace(db: ReturnType<typeof openDb>, id: string): boolean {
  const r = db.prepare(`DELETE FROM workspaces WHERE id = ?`).run(id);
  return r.changes > 0;
}

export function getConnectionUri(db: ReturnType<typeof openDb>, workspaceId: string): string | null {
  const w = getWorkspace(db, workspaceId);
  if (!w?.connection_uri_enc) return null;
  const passphrase = getPassphrase();
  let uri = tryDecrypt(w.connection_uri_enc, passphrase);
  if (uri === null) {
    // Legacy rows created before the key file existed are dev-passphrase encrypted —
    // self-heal: decrypt with the dev passphrase and re-encrypt under the current key.
    uri = tryDecrypt(w.connection_uri_enc, DEV_PASSPHRASE);
    if (uri !== null) {
      db.prepare(`UPDATE workspaces SET connection_uri_enc = ? WHERE id = ?`).run(encryptSecret(uri, passphrase), w.id);
      console.log(JSON.stringify({ msg: "workspace_encryption_migrated", workspace_id: w.id }));
    }
  }
  if (uri === null) throw new Error(`failed to decrypt workspace "${w.name}" connection URI — encryption key mismatch`);
  return uri;
}

/**
 * Re-encrypt every saved connection URI under a new passphrase and persist it to the key
 * file (Settings → rotation). Verifies all rows decrypt BEFORE mutating anything, so a
 * wrong/lost key aborts with no changes.
 */
export function rotateWorkspacePassphrase(db: ReturnType<typeof openDb>, newPassphrase: string): { count: number } {
  if (process.env.DBHUB_PASSPHRASE) {
    throw new Error("encryption key is managed by DBHUB_PASSPHRASE — unset the env var to manage it from Settings");
  }
  const old = getPassphrase();
  const rows = listWorkspaces(db).filter((w): w is Workspace & { connection_uri_enc: string } => !!w.connection_uri_enc);
  const uris = new Map<string, string>();
  for (const w of rows) {
    const uri = tryDecrypt(w.connection_uri_enc, old) ?? tryDecrypt(w.connection_uri_enc, DEV_PASSPHRASE);
    if (uri === null) throw new Error(`workspace "${w.name}" cannot be decrypted with the current key`);
    uris.set(w.id, uri);
  }
  saveLocalPassphrase(newPassphrase);
  db.exec("BEGIN");
  try {
    for (const [id, uri] of uris) {
      db.prepare(`UPDATE workspaces SET connection_uri_enc = ? WHERE id = ?`).run(encryptSecret(uri, newPassphrase), id);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return { count: uris.size };
}

export function getWorkspaceSslMode(db: ReturnType<typeof openDb>, workspaceId: string): "disable" | "prefer" | "require" {
  const w = getWorkspace(db, workspaceId);
  return (w?.ssl_mode as any) ?? "prefer";
}

export function redactUri(uri: string): string {
  return uri.replace(/:[^:@/]+@/, ":***@");
}
