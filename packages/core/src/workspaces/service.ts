// Workspace manager (spec §9.1, §12.1). Credentials encrypted at rest, never logged/returned.
import { randomUUID } from "node:crypto";
import { openDb } from "../db/client.js";
import type { WorkspaceRow as Workspace, Engine, WorkspacePublic, SslMode } from "@dbhub/types";
import { encryptSecret, decryptSecret } from "../crypto/credentials.js";

export type { WorkspacePublic } from "@dbhub/types";

const DEV_PASSPHRASE = "dbhub-dev-passphrase-change-me";

export function getPassphrase(): string {
  const p = process.env.DBHUB_PASSPHRASE;
  if (p) return p;
  // Phase 1 dev fallback: warn loudly so users know to set a real passphrase.
  console.warn(JSON.stringify({ warn: "DBHUB_PASSPHRASE not set — using dev passphrase for workspace encryption. Set DBHUB_PASSPHRASE in production." }));
  return DEV_PASSPHRASE;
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
  return decryptSecret(w.connection_uri_enc, getPassphrase());
}

export function getWorkspaceSslMode(db: ReturnType<typeof openDb>, workspaceId: string): "disable" | "prefer" | "require" {
  const w = getWorkspace(db, workspaceId);
  return (w?.ssl_mode as any) ?? "prefer";
}

export function redactUri(uri: string): string {
  return uri.replace(/:[^:@/]+@/, ":***@");
}
