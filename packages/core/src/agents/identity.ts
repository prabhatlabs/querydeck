// Agent identity + tokens (spec §9.2). Tokens are looked up by SHA-256 hash at rest;
// an encrypted copy (`token_enc`, same local key as workspace credentials) lets the
// signed-in human reveal or copy the token later. Agent ids are name-derived; duplicate
// names are rejected explicitly.
import { randomBytes } from "node:crypto";
import type { AgentPublic, AgentRow, AgentWorkspace } from "@querydeck/types";
import type { Db } from "../db/client.js";
import { sha256Hex } from "../crypto/hash.js";
import { decryptSecret, encryptSecret } from "../crypto/credentials.js";
import { DEV_PASSPHRASE, readPreviousPassphrase, resolvePassphrase } from "../crypto/localKey.js";
import { QueryDeckError } from "../errors.js";
import { applyPolicyPreset, DEFAULT_MONGO_POLICY, DEFAULT_SQL_POLICY } from "@querydeck/types";

export type { AgentPublic } from "@querydeck/types";

export function hashToken(token: string): string {
  return sha256Hex(token);
}

function generateToken(): string {
  return `querydeck_${randomBytes(24).toString("base64url")}`;
}

function tryDecryptToken(enc: string, passphrase: string): string | null {
  try {
    return decryptSecret(enc, passphrase);
  } catch {
    return null;
  }
}

function decryptStoredToken(enc: string, agentId: string): string {
  const passphrase = resolvePassphrase();
  let token = tryDecryptToken(enc, passphrase);
  if (token === null) {
    const previous = readPreviousPassphrase();
    if (previous) token = tryDecryptToken(enc, previous);
  }
  if (token === null) token = tryDecryptToken(enc, DEV_PASSPHRASE);
  if (token === null) {
    throw new QueryDeckError(
      `failed to decrypt token for agent "${agentId}" — encryption key mismatch`,
      "DECRYPT_FAILED",
      500,
    );
  }
  return token;
}

function assertWorkspacesExist(db: Db, workspaceIds: string[]): void {
  for (const wid of workspaceIds) {
    const w = db.prepare(`SELECT id FROM workspaces WHERE id = ?`).get(wid);
    if (!w) throw new QueryDeckError(`workspace ${wid} not found`, "WORKSPACE_NOT_FOUND", 400);
  }
}

function insertDefaultPolicies(db: Db, agentId: string, workspaceIds: string[], skipExisting: boolean): void {
  for (const wid of workspaceIds) {
    if (skipExisting) {
      const existing = db
        .prepare(`SELECT policy_json FROM agent_policies WHERE agent_id = ? AND workspace_id = ?`)
        .get(agentId, wid);
      if (existing) continue;
    }
    const w = db.prepare(`SELECT engine, environment FROM workspaces WHERE id = ?`).get(wid) as
      { engine: string; environment: string } | undefined;
    if (!w) continue;
    const base = w.engine === "postgres" ? DEFAULT_SQL_POLICY : DEFAULT_MONGO_POLICY;
    // A prod workspace gets the prod-read preset: read only, tighter limits,
    // slower rate, export disabled, and environment=prod so prod-write alerts fire.
    const policy =
      w.environment === "prod"
        ? applyPolicyPreset(base, "prod-read", "prod")
        : applyPolicyPreset(base, "read-analytics", "dev");
    db.prepare(`INSERT OR REPLACE INTO agent_policies (agent_id, workspace_id, policy_json) VALUES (?, ?, ?)`).run(
      agentId,
      wid,
      JSON.stringify(policy),
    );
  }
}

export function createAgent(db: Db, name: string, workspaceIds: string[]): { agent: AgentPublic; token: string } {
  const id = name.replace(/[^a-zA-Z0-9_-]/g, "-").toLowerCase();
  if (!id) throw new QueryDeckError("invalid agent name", "INVALID_AGENT_NAME", 400);
  const existing = db.prepare(`SELECT id FROM agents WHERE id = ?`).get(id);
  if (existing) throw new QueryDeckError(`agent "${id}" already exists — choose a different name`, "AGENT_EXISTS", 409);
  assertWorkspacesExist(db, workspaceIds);
  const token = generateToken();
  const tokenEnc = encryptSecret(token, resolvePassphrase());
  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO agents (id, name, token_hash, token_enc, created_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`,
    ).run(id, name, hashToken(token), tokenEnc);
    for (const wid of workspaceIds) {
      // Bindings are effective immediately — the policy is the only gate.
      db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES (?, ?)`).run(id, wid);
    }
    insertDefaultPolicies(db, id, workspaceIds, false);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return { agent: getAgentPublic(db, id)!, token };
}

function workspaceIdsOf(db: Db, agentId: string): string[] {
  return (
    db.prepare(`SELECT workspace_id FROM agent_workspaces WHERE agent_id = ?`).all(agentId) as {
      workspace_id: string;
    }[]
  ).map((r) => r.workspace_id);
}

function toPublicAgent(a: AgentRow, workspaceIds: string[]): AgentPublic {
  return { id: a.id, name: a.name, workspaceIds, created_at: a.created_at, revoked: !!a.revoked_at };
}

export function getAgentPublic(db: Db, id: string): AgentPublic | null {
  const a = db.prepare(`SELECT * FROM agents WHERE id = ?`).get(id) as AgentRow | undefined;
  return a ? toPublicAgent(a, workspaceIdsOf(db, id)) : null;
}

/**
 * Reveal the stored token for the signed-in human. Legacy profiles created before
 * encrypted token storage have no recoverable token (rotate to issue a new one).
 */
export function getAgentToken(db: Db, id: string): string {
  const a = db.prepare(`SELECT id, token_enc FROM agents WHERE id = ?`).get(id) as
    { id: string; token_enc: string | null } | undefined;
  if (!a) throw new QueryDeckError(`agent ${id} not found`, "AGENT_NOT_FOUND", 404);
  if (!a.token_enc) {
    throw new QueryDeckError(
      "this agent's token cannot be recovered — rotate the token to issue a new one",
      "TOKEN_UNRECOVERABLE",
      409,
    );
  }
  return decryptStoredToken(a.token_enc, id);
}

/** Issue a new token for an agent; the previous token stops working immediately. */
export function rotateAgentToken(db: Db, id: string): string {
  const a = db.prepare(`SELECT id FROM agents WHERE id = ?`).get(id);
  if (!a) throw new QueryDeckError(`agent ${id} not found`, "AGENT_NOT_FOUND", 404);
  const token = generateToken();
  db.prepare(`UPDATE agents SET token_hash = ?, token_enc = ? WHERE id = ?`).run(
    hashToken(token),
    encryptSecret(token, resolvePassphrase()),
    id,
  );
  return token;
}

/** Workspaces an agent is bound to (id/name/engine only — never credentials). */
export function getAgentWorkspaces(db: Db, agentId: string): AgentWorkspace[] {
  return db
    .prepare(
      `SELECT w.id, w.name, w.engine FROM workspaces w
       JOIN agent_workspaces aw ON aw.workspace_id = w.id
       WHERE aw.agent_id = ?
       ORDER BY w.created_at, w.id`,
    )
    .all(agentId) as unknown as AgentWorkspace[];
}

export function listAgents(db: Db): AgentPublic[] {
  const agents = db.prepare(`SELECT * FROM agents ORDER BY created_at DESC`).all() as unknown as AgentRow[];
  const bindings = db.prepare(`SELECT agent_id, workspace_id FROM agent_workspaces`).all() as {
    agent_id: string;
    workspace_id: string;
  }[];
  const byAgent = new Map<string, string[]>();
  for (const b of bindings) {
    const list = byAgent.get(b.agent_id) ?? [];
    list.push(b.workspace_id);
    byAgent.set(b.agent_id, list);
  }
  return agents.map((a) => toPublicAgent(a, byAgent.get(a.id) ?? []));
}

export function revokeAgent(db: Db, id: string): boolean {
  const r = db.prepare(`UPDATE agents SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND revoked_at IS NULL`).run(id);
  return r.changes > 0;
}

/**
 * Undo a revocation: the profile and its existing token work again.
 * Only the revocation flag is cleared — bindings and policies are untouched.
 */
export function reactivateAgent(db: Db, id: string): boolean {
  const r = db.prepare(`UPDATE agents SET revoked_at = NULL WHERE id = ? AND revoked_at IS NOT NULL`).run(id);
  return r.changes > 0;
}

/**
 * Remove an agent profile for good. The token stops working immediately.
 * FK cascades clean bindings, policies, policy versions and elevation grants;
 * views owned by the agent are kept and unowned (owner_agent_id SET NULL).
 * The audit log (query_log) keeps its rows.
 */
export function deleteAgent(db: Db, id: string): boolean {
  return Number(db.prepare(`DELETE FROM agents WHERE id = ?`).run(id).changes) > 0;
}

export function resolveAgent(db: Db, token: string | null | undefined): AgentPublic | null {
  if (!token) return null;
  const a = db.prepare(`SELECT * FROM agents WHERE token_hash = ?`).get(hashToken(token)) as AgentRow | undefined;
  if (!a || a.revoked_at) return null;
  return toPublicAgent(a, workspaceIdsOf(db, a.id));
}

export function setWorkspaceBinding(db: Db, agentId: string, workspaceIds: string[]): void {
  const agent = getAgentPublic(db, agentId);
  if (!agent) throw new QueryDeckError(`agent ${agentId} not found`, "AGENT_NOT_FOUND", 404);
  assertWorkspacesExist(db, workspaceIds);
  db.exec("BEGIN");
  try {
    db.prepare(`DELETE FROM agent_workspaces WHERE agent_id = ?`).run(agentId);
    for (const wid of workspaceIds) {
      // Bindings are effective immediately — the policy is the only gate.
      db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES (?, ?)`).run(agentId, wid);
    }
    // Keep existing policies for re-bound workspaces; default (read-only) for new ones.
    insertDefaultPolicies(db, agentId, workspaceIds, true);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
