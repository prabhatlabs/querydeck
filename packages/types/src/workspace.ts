import type { Engine } from "./engine.js";
import type { SslMode } from "./ssl.js";

export interface WorkspaceRow {
  id: string;
  name: string;
  engine: Engine;
  connection_uri_enc: string | null;
  ssl_mode: SslMode;
  created_at: string;
}

export interface WorkspacePublic {
  id: string;
  name: string;
  engine: Engine;
  created_at: string;
}

// Detail returned by GET /api/workspaces/:id. The URI is REDACTED — raw credentials
// never leave the server. Editing keeps the stored URI when connectionUri is omitted.
export interface WorkspaceDetail {
  id: string;
  name: string;
  engine: Engine;
  ssl_mode: SslMode;
  connection_uri_redacted: string | null;
  has_credentials: boolean;
}

export interface CreateWorkspaceInput {
  name: string;
  engine: Engine;
  connectionUri?: string;
  ssl?: SslMode;
}

export interface UpdateWorkspaceInput {
  name?: string;
  connectionUri?: string;
  ssl?: SslMode;
}

// host: credential-free first host[:port] from the connection URI, for UI display.
export type WorkspaceTestResult =
  | { ok: true; user?: string; version?: string; host?: string }
  | { ok: false; error: string; host?: string };