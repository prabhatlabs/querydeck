// Approval + elevation types (v2). Requests are created by agents (or the UI for a
// prod binding) and decided by the local human. Grants are scoped and time-boxed.

export type ApprovalKind = "bind" | "elevate" | "write_confirm";
export type ApprovalStatus = "pending" | "approved" | "denied" | "expired" | "consumed";

export interface ApprovalPublic {
  id: string;
  kind: ApprovalKind;
  agent_id: string | null;
  workspace_id: string | null;
  payload: unknown;
  status: ApprovalStatus;
  reason: string | null;
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
  expires_at: string | null;
}

export interface ElevationGrantPublic {
  id: string;
  agent_id: string;
  workspace_id: string;
  ops: string[];
  scopes: Array<Record<string, string>>;
  granted_by: string;
  granted_at: string;
  expires_at: string;
  revoked_at: string | null;
}

export interface RequestElevationInput {
  workspaceId: string;
  ops: string[];
  scopes?: Array<{ schema?: string; table?: string; db?: string; collection?: string }>;
  reason?: string;
  ttlSeconds?: number;
  /** For write_confirm requests. */
  payload?: unknown;
}

export interface ApprovalDecisionInput {
  reason?: string;
}
