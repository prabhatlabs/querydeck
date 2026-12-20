import type { Engine } from "./engine.js";
import type { SslMode, TlsInput } from "./ssl.js";
import type { PolicyEnvironment } from "./policy.js";

export interface WorkspaceRow {
  id: string;
  name: string;
  engine: Engine;
  environment: PolicyEnvironment;
  connection_uri_enc: string | null;
  replica_uri_enc: string | null;
  tls_config_enc: string | null;
  ssl_mode: SslMode;
  connect_timeout_ms: number | null;
  created_at: string;
}

export interface WorkspacePublic {
  id: string;
  name: string;
  engine: Engine;
  environment: PolicyEnvironment;
  created_at: string;
}

// Detail returned by GET /api/workspaces/:id. The URI is REDACTED — this payload
// never includes the password. Editing keeps the stored URI when connectionUri is omitted.
export interface WorkspaceDetail {
  id: string;
  name: string;
  engine: Engine;
  environment: PolicyEnvironment;
  ssl_mode: SslMode;
  connection_uri_redacted: string | null;
  has_credentials: boolean;
  /** True when the URI is held only in server memory (not persisted). */
  session_credentials: boolean;
  has_replica: boolean;
  /** TLS material presence only; the PEM text is never returned here. */
  has_ca_cert: boolean;
  has_client_cert: boolean;
  connect_timeout_ms: number | null;
}

// Human session only (GET /api/workspaces/:id/connection). The edit dialog uses this
// to show the saved password. Do not log it, and do not return it from list or detail.
export interface WorkspaceConnectionSecret {
  connectionUri: string | null;
}

export interface CreateWorkspaceInput {
  name: string;
  engine: Engine;
  environment?: PolicyEnvironment;
  connectionUri?: string;
  replicaUri?: string;
  ssl?: SslMode;
  tls?: TlsInput;
  /** False keeps the URI in server memory only (never persisted). Defaults to true. */
  persistCredentials?: boolean;
  /** Per-workspace connection timeout in milliseconds. Null uses the driver default. */
  connectTimeoutMs?: number | null;
}

export interface UpdateWorkspaceInput {
  name?: string;
  environment?: PolicyEnvironment;
  connectionUri?: string;
  replicaUri?: string;
  ssl?: SslMode;
  tls?: TlsInput;
  persistCredentials?: boolean;
  connectTimeoutMs?: number | null;
}

// host: credential-free first host[:port] from the connection URI, for UI display.
export type WorkspaceTestResult =
  { ok: true; user?: string; version?: string; host?: string } | { ok: false; error: string; host?: string };
