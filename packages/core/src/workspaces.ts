// Workspace manager (spec §9.1, §12.1). Credentials encrypted at rest, never logged/returned.
import { randomUUID } from "node:crypto";
import { openDb, type Workspace, type Engine } from "./db.js";
import { encryptSecret, decryptSecret } from "./crypto.js";

export interface WorkspacePublic {
  id: string;
  name: string;
  engine: Engine;
  created_at: string;
}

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

export function createWorkspace(db: ReturnType<typeof openDb>, input: { name: string; engine: Engine; connectionUri?: string }): WorkspacePublic {
  const id = randomUUID();
  const enc = input.connectionUri ? encryptSecret(input.connectionUri, getPassphrase()) : null;
  db.prepare(`INSERT INTO workspaces (id, name, engine, connection_uri_enc) VALUES (?, ?, ?, ?)`).run(id, input.name.trim(), input.engine, enc);
  return toPublic(db.prepare(`SELECT * FROM workspaces WHERE id = ?`).get(id) as unknown as Workspace);
}

export function listWorkspacesPublic(db: ReturnType<typeof openDb>): WorkspacePublic[] {
  return (db.prepare(`SELECT * FROM workspaces ORDER BY created_at DESC`).all() as unknown as Workspace[]).map(toPublic);
}

export function getWorkspace(db: ReturnType<typeof openDb>, id: string): Workspace | null {
  return (db.prepare(`SELECT * FROM workspaces WHERE id = ?`).get(id) as unknown as Workspace) ?? null;
}

export function updateWorkspace(db: ReturnType<typeof openDb>, id: string, input: { name?: string; connectionUri?: string }): WorkspacePublic | null {
  const w = getWorkspace(db, id);
  if (!w) return null;
  const name = input.name?.trim() ? input.name.trim() : w.name;
  const enc = input.connectionUri !== undefined
    ? (input.connectionUri ? encryptSecret(input.connectionUri, getPassphrase()) : null)
    : w.connection_uri_enc;
  db.prepare(`UPDATE workspaces SET name = ?, connection_uri_enc = ? WHERE id = ?`).run(name, enc, id);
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

export function redactUri(uri: string): string {
  return uri.replace(/:[^:@/]+@/, ":***@");
}
