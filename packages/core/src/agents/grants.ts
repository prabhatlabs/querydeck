// Elevation grants (v2). A grant is a TIME-BOXED capability minted under the
// policy's `elevated` envelope. The policy is the ONLY gate: there is no
// approval queue and no human decision.
//
// Two layers:
// - The envelope (policy.elevated) decides WHAT may be elevated: which ops,
//   which scopes, and for how long. It is enforced at mint time AND at use
//   time, so narrowing the policy revokes live elevation.
// - The grant row records WHEN it was minted and until when it expires.
//
// Break-glass use of a grant is tagged in the audit log (see withQueryLog).
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.js";
import { QueryDeckError } from "../errors.js";
import type { ElevatedScope, Engine } from "@querydeck/types";
import { getMongoPolicy, getSqlPolicy } from "./policy.js";

export interface ElevationGrant {
  id: string;
  agent_id: string;
  workspace_id: string;
  ops_json: string;
  scopes_json: string;
  granted_by: string;
  granted_at: string;
  expires_at: string;
  revoked_at: string | null;
}

const nowIso = () => new Date().toISOString();
const inSeconds = (s: number) => new Date(Date.now() + s * 1000).toISOString();

/** Dangerous-read tiers an elevation may unlock (mirrors assertDangerousAllowed). */
export const ELEVATABLE_DANGEROUS_KINDS = ["export", "fullScan", "crossCollection"] as const;

/**
 * Upper bound on active elevation grants per agent and workspace. Grants are
 * self-served, so without a cap a looping agent could grow the table forever.
 */
export const MAX_ACTIVE_GRANTS_PER_AGENT = 10;

export function getGrant(db: Db, id: string): ElevationGrant | null {
  const row = db.prepare(`SELECT * FROM elevation_grants WHERE id = ?`).get(id) as ElevationGrant | undefined;
  return row ?? null;
}

/** Grants that are unrevoked and unexpired. */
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

/** The object a grant or envelope is scoped to. */
export interface GrantScope {
  schema?: string;
  table?: string;
  db?: string;
  collection?: string;
}

/**
 * Every dimension the GRANT names must match the request. A grant that names no
 * dimension applies to the whole workspace.
 */
function scopeMatches(scope: ElevatedScope, target?: GrantScope): boolean {
  if (!target) return true;
  if (scope.schema !== undefined && scope.schema !== target.schema) return false;
  if (scope.table !== undefined && scope.table !== target.table) return false;
  if (scope.db !== undefined && scope.db !== target.db) return false;
  if (scope.collection !== undefined && scope.collection !== target.collection) return false;
  return true;
}

/** True when an active grant covers this op + scope. */
export function grantCovers(grants: ElevationGrant[], op: string, scope?: GrantScope): boolean {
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

/** Public (UI) shape for a grant. */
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

export function revokeGrant(db: Db, id: string): boolean {
  return (
    Number(
      db.prepare(`UPDATE elevation_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`).run(nowIso(), id)
        .changes,
    ) > 0
  );
}

// --- Envelope enforcement -------------------------------------------------------------

/** The elevated envelope of an agent's policy for one workspace. */
export interface ElevationEnvelope {
  enabled: boolean;
  ttlSeconds: number;
  ops: string[];
  scopes: ElevatedScope[];
}

function envelopeOf(db: Db, agentId: string, workspaceId: string, engine: Engine): ElevationEnvelope {
  const policy =
    engine === "postgres" ? getSqlPolicy(db, agentId, workspaceId) : getMongoPolicy(db, agentId, workspaceId);
  return policy.elevated;
}

/**
 * True when the policy's envelope authorises this op for this scope. Enforced at
 * mint time and again at use time, so tightening the policy revokes live grants.
 */
export function envelopeAllows(envelope: ElevationEnvelope, op: string, scope?: GrantScope): boolean {
  if (!envelope.enabled) return false;
  if (!envelope.ops.includes(op) && !envelope.ops.includes("*")) return false;
  return envelopeCoversScope(envelope, scope);
}

/** True when the envelope's scope list covers the requested object. */
export function envelopeCoversScope(envelope: ElevationEnvelope, scope?: GrantScope): boolean {
  if (envelope.scopes.length === 0) return true;
  return envelope.scopes.some((s) => scopeMatches(s, scope));
}

/**
 * Mint an elevation grant from the policy envelope — no human decision. The
 * request is refused when the envelope does not cover it; the TTL is capped by
 * the envelope. Returns the new grant.
 */
export function mintElevationGrant(
  db: Db,
  input: {
    agentId: string;
    workspaceId: string;
    engine: Engine;
    ops: string[];
    scopes?: ElevatedScope[];
    ttlSeconds?: number;
    grantedBy?: string;
  },
): ElevationGrant {
  const envelope = envelopeOf(db, input.agentId, input.workspaceId, input.engine);
  if (!envelope.enabled) {
    throw QueryDeckError.blocked("this agent's policy does not allow elevated access", "ELEVATION_DISABLED", 403);
  }
  const scopes = input.scopes ?? [];
  for (const op of input.ops) {
    if (!envelopeAllows(envelope, op)) {
      throw QueryDeckError.blocked(
        `the policy envelope does not allow elevating "${op}"`,
        "ELEVATION_NOT_ALLOWED",
        403,
      );
    }
  }
  for (const scope of scopes) {
    if (!envelopeCoversScope(envelope, { schema: scope.schema, table: scope.table })) {
      throw QueryDeckError.blocked(
        "the policy envelope does not cover the requested scope",
        "ELEVATION_SCOPE_DENIED",
        403,
      );
    }
  }
  const ttl = Math.min(Math.max(30, input.ttlSeconds ?? envelope.ttlSeconds), envelope.ttlSeconds);

  // Re-requesting the same elevation reuses the live grant instead of stacking rows.
  const active = getActiveGrants(db, input.agentId, input.workspaceId);
  const wanted = input.scopes ?? [];
  const sameScopes = (a: ElevatedScope[], b: ElevatedScope[]) =>
    a.length === b.length && a.every((s, i) => JSON.stringify(s) === JSON.stringify(b[i]));
  const existing = active.find((grant) => {
    const { ops, scopes } = parseGrant(grant);
    return ops.length === input.ops.length && ops.every((op) => input.ops.includes(op)) && sameScopes(scopes, wanted);
  });
  if (existing) return existing;

  if (active.length >= MAX_ACTIVE_GRANTS_PER_AGENT) {
    throw QueryDeckError.blocked(
      `too many active elevation grants (max ${MAX_ACTIVE_GRANTS_PER_AGENT}) — wait for one to expire`,
      "ELEVATION_TOO_MANY",
      429,
    );
  }

  const id = randomUUID();
  db.prepare(
    `INSERT INTO elevation_grants (id, agent_id, workspace_id, ops_json, scopes_json, granted_by, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.agentId,
    input.workspaceId,
    JSON.stringify(input.ops),
    JSON.stringify(scopes),
    input.grantedBy ?? "agent",
    inSeconds(ttl),
  );
  return getGrant(db, id)!;
}
