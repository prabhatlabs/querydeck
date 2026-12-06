// Approval requests + time-boxed elevation grants (v2). The local human is the
// approver; agents create pending requests and may only act once approved. Every grant
// is scoped (ops + objects) and expires automatically. Break-glass = an approved
// elevation that adds an op the base policy denied.
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.js";
import { QueryDeckError } from "../errors.js";
import type { ElevatedScope } from "@querydeck/types";
import { sha256Hex } from "../crypto/hash.js";

export type ApprovalKind = "bind" | "elevate" | "write_confirm";
export type ApprovalStatus = "pending" | "approved" | "denied" | "expired" | "consumed";

export interface ApprovalRequest {
  id: string;
  kind: ApprovalKind;
  agent_id: string | null;
  workspace_id: string | null;
  payload_json: string;
  status: ApprovalStatus;
  reason: string | null;
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
  expires_at: string | null;
}

export interface ElevationGrant {
  id: string;
  agent_id: string;
  workspace_id: string;
  request_id: string | null;
  ops_json: string;
  scopes_json: string;
  granted_by: string;
  granted_at: string;
  expires_at: string;
  revoked_at: string | null;
}

const nowIso = () => new Date().toISOString();
const inSeconds = (s: number) => new Date(Date.now() + s * 1000).toISOString();

/** Deterministic JSON stringify (sorted keys) so a retried write hashes identically. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function hashPayload(payload: unknown): string {
  return sha256Hex(stableStringify(payload));
}

export function createApprovalRequest(
  db: Db,
  input: {
    kind: ApprovalKind;
    agentId?: string | null;
    workspaceId?: string | null;
    payload: unknown;
    ttlSeconds?: number;
  },
): ApprovalRequest {
  const id = randomUUID();
  const ttl = input.ttlSeconds ?? 900;
  db.prepare(
    `INSERT INTO approval_requests (id, kind, agent_id, workspace_id, payload_json, status, expires_at)
     VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
  ).run(
    id,
    input.kind,
    input.agentId ?? null,
    input.workspaceId ?? null,
    JSON.stringify(input.payload),
    inSeconds(ttl),
  );
  return getApproval(db, id)!;
}

export function getApproval(db: Db, id: string): ApprovalRequest | null {
  const row = db.prepare(`SELECT * FROM approval_requests WHERE id = ?`).get(id) as ApprovalRequest | undefined;
  if (!row) return null;
  if (row.status === "pending" && row.expires_at && row.expires_at < nowIso()) {
    db.prepare(`UPDATE approval_requests SET status = 'expired' WHERE id = ?`).run(id);
    return { ...row, status: "expired" };
  }
  return row;
}

export function listApprovals(db: Db, status?: ApprovalStatus): ApprovalRequest[] {
  const rows = status
    ? (db
        .prepare(`SELECT * FROM approval_requests WHERE status = ? ORDER BY created_at DESC LIMIT 200`)
        .all(status) as unknown as ApprovalRequest[])
    : (db
        .prepare(`SELECT * FROM approval_requests ORDER BY created_at DESC LIMIT 200`)
        .all() as unknown as ApprovalRequest[]);
  return rows.map((r) =>
    r.status === "pending" && r.expires_at && r.expires_at < nowIso() ? { ...r, status: "expired" as const } : r,
  );
}

/** Approve/deny a pending request. Elevation approvals also create a grant. */
export function decideApproval(
  db: Db,
  id: string,
  decision: "approved" | "denied",
  decidedBy = "local",
  reason?: string,
): ApprovalRequest {
  const req = getApproval(db, id);
  if (!req) throw new QueryDeckError("approval request not found", "APPROVAL_NOT_FOUND", 404);
  if (req.status !== "pending") throw new QueryDeckError(`request is ${req.status}`, "APPROVAL_NOT_PENDING", 409);
  const ts = nowIso();
  db.exec("BEGIN");
  try {
    db.prepare(`UPDATE approval_requests SET status = ?, decided_at = ?, decided_by = ?, reason = ? WHERE id = ?`).run(
      decision,
      ts,
      decidedBy,
      reason ?? null,
      id,
    );
    if (decision === "approved" && req.kind === "elevate") {
      const payload = JSON.parse(req.payload_json) as {
        ops?: string[];
        scopes?: ElevatedScope[];
        ttlSeconds?: number;
      };
      const ttl = Math.min(Math.max(30, payload.ttlSeconds ?? 900), 86_400);
      db.prepare(
        `INSERT INTO elevation_grants
           (id, agent_id, workspace_id, request_id, ops_json, scopes_json, granted_by, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        randomUUID(),
        req.agent_id,
        req.workspace_id,
        req.id,
        JSON.stringify(payload.ops ?? []),
        JSON.stringify(payload.scopes ?? []),
        decidedBy,
        inSeconds(ttl),
      );
    }
    if (decision === "approved" && req.kind === "bind" && req.agent_id && req.workspace_id) {
      db.prepare(
        `UPDATE agent_workspaces SET approval_status = 'approved' WHERE agent_id = ? AND workspace_id = ?`,
      ).run(req.agent_id, req.workspace_id);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return getApproval(db, id)!;
}

export function consumeApproval(db: Db, id: string): void {
  db.prepare(`UPDATE approval_requests SET status = 'consumed' WHERE id = ? AND status = 'approved'`).run(id);
}

export function getActiveGrants(db: Db, agentId: string, workspaceId: string): ElevationGrant[] {
  return db
    .prepare(
      `SELECT * FROM elevation_grants
       WHERE agent_id = ? AND workspace_id = ? AND revoked_at IS NULL AND expires_at > ?`,
    )
    .all(agentId, workspaceId, nowIso()) as unknown as ElevationGrant[];
}

export function parseGrant(grant: ElevationGrant): { ops: string[]; scopes: ElevatedScope[] } {
  try {
    return {
      ops: JSON.parse(grant.ops_json) as string[],
      scopes: JSON.parse(grant.scopes_json) as ElevatedScope[],
    };
  } catch {
    return { ops: [], scopes: [] };
  }
}

function scopeMatches(
  scope: ElevatedScope,
  target?: { schema?: string; table?: string; db?: string; collection?: string },
): boolean {
  if (!target) return true;
  if (scope.schema !== undefined && scope.schema !== target.schema) return false;
  if (scope.table !== undefined && scope.table !== target.table) return false;
  if (scope.db !== undefined && scope.db !== target.db) return false;
  if (scope.collection !== undefined && scope.collection !== target.collection) return false;
  return true;
}

/** True when an active grant covers this operation + object scope. */
export function grantCovers(
  grants: ElevationGrant[],
  op: string,
  scope?: { schema?: string; table?: string; db?: string; collection?: string },
): boolean {
  for (const grant of grants) {
    const { ops, scopes } = parseGrant(grant);
    if (!ops.includes(op) && !ops.includes("*")) continue;
    if (scopes.length === 0) return true;
    if (scopes.some((s) => scopeMatches(s, scope))) return true;
  }
  return false;
}

export function listGrants(
  db: Db,
  opts: { agentId?: string; workspaceId?: string; activeOnly?: boolean } = {},
): ElevationGrant[] {
  const clauses: string[] = [];
  const params: string[] = [];
  if (opts.agentId) {
    clauses.push("agent_id = ?");
    params.push(opts.agentId);
  }
  if (opts.workspaceId) {
    clauses.push("workspace_id = ?");
    params.push(opts.workspaceId);
  }
  if (opts.activeOnly) {
    clauses.push("revoked_at IS NULL AND expires_at > ?");
    params.push(nowIso());
  }
  const where = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
  return db
    .prepare(`SELECT * FROM elevation_grants${where} ORDER BY granted_at DESC LIMIT 500`)
    .all(...params) as unknown as ElevationGrant[];
}

/** Public (UI/MCP) shape for an approval request: payload is parsed JSON. */
export function toApprovalPublic(req: ApprovalRequest) {
  return {
    id: req.id,
    kind: req.kind,
    agent_id: req.agent_id,
    workspace_id: req.workspace_id,
    payload: safeJson(req.payload_json),
    status: req.status,
    reason: req.reason,
    created_at: req.created_at,
    decided_at: req.decided_at,
    decided_by: req.decided_by,
    expires_at: req.expires_at,
  };
}

export function toGrantPublic(grant: ElevationGrant) {
  const { ops, scopes } = parseGrant(grant);
  return {
    id: grant.id,
    agent_id: grant.agent_id,
    workspace_id: grant.workspace_id,
    ops,
    scopes: scopes as Array<Record<string, string>>,
    granted_by: grant.granted_by,
    granted_at: grant.granted_at,
    expires_at: grant.expires_at,
    revoked_at: grant.revoked_at,
  };
}

function safeJson(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function getGrantByRequest(db: Db, requestId: string): ElevationGrant | null {
  return (
    (db.prepare(`SELECT * FROM elevation_grants WHERE request_id = ?`).get(requestId) as ElevationGrant | undefined) ??
    null
  );
}

export function revokeGrant(db: Db, id: string): boolean {
  return (
    Number(
      db.prepare(`UPDATE elevation_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`).run(nowIso(), id)
        .changes,
    ) > 0
  );
}

/** True when the agent has an approved, unconsumed write confirmation for this payload. */
export function hasWriteConfirmation(
  db: Db,
  agentId: string,
  workspaceId: string,
  payload: unknown,
): ApprovalRequest | null {
  const hash = hashPayload(payload);
  const rows = db
    .prepare(
      `SELECT * FROM approval_requests
       WHERE kind = 'write_confirm' AND agent_id = ? AND workspace_id = ? AND status = 'approved'
         AND (expires_at IS NULL OR expires_at > ?)
       ORDER BY created_at DESC LIMIT 20`,
    )
    .all(agentId, workspaceId, nowIso()) as unknown as ApprovalRequest[];
  return rows.find((r) => hashPayload(JSON.parse(r.payload_json)) === hash) ?? null;
}
