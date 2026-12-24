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

const SQL_OPERATIONS = ["read", "insert", "update", "delete", "ddl"] as const;
const MONGO_OPERATIONS = [
  "find",
  "aggregate",
  "count",
  "estimatedCount",
  "distinct",
  "describe",
  "insert",
  "update",
  "delete",
] as const;

/** Operations that may appear in an elevation request for the engine. */
export function validElevationOps(engine: Engine): ReadonlySet<string> {
  const own = engine === "postgres" ? SQL_OPERATIONS : MONGO_OPERATIONS;
  return new Set<string>([...own, ...ELEVATABLE_DANGEROUS_KINDS]);
}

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

function scopeHasConstraints(scope: GrantScope): boolean {
  return (
    scope.schema !== undefined ||
    scope.table !== undefined ||
    scope.db !== undefined ||
    scope.collection !== undefined
  );
}

/**
 * Every dimension the GRANT/envelope names must match the request. A scope that
 * names no dimension applies to the whole workspace; a constrained scope never
 * covers an un-scoped request (fail closed when the target cannot be named).
 */
function scopeMatches(scope: ElevatedScope, target?: GrantScope): boolean {
  if (!target) return !scopeHasConstraints(scope);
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
  if (!scope) return false;
  // The requested scope must be at least as narrow as some envelope scope: a
  // broad request (e.g. schema-only) cannot ride a table-specific envelope.
  return envelope.scopes.some((s) => scopeMatches(s, scope));
}

function validateScope(engine: Engine, raw: unknown, index: number): ElevatedScope {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new QueryDeckError(`elevation scope ${index} must be an object`, "ELEVATION_SCOPE_INVALID", 400);
  }
  const entries = raw as Record<string, unknown>;
  const allowed = engine === "postgres" ? ["schema", "table"] : ["db", "collection"];
  for (const key of Object.keys(entries)) {
    if (!allowed.includes(key)) {
      throw new QueryDeckError(
        `elevation scope ${index} has field "${key}" which is not valid for ${engine}`,
        "ELEVATION_SCOPE_INVALID",
        400,
      );
    }
    const value = entries[key];
    if (value !== undefined && (typeof value !== "string" || value.trim() === "")) {
      throw new QueryDeckError(
        `elevation scope ${index} field "${key}" must be a non-empty string`,
        "ELEVATION_SCOPE_INVALID",
        400,
      );
    }
  }
  if (!scopeHasConstraints(entries as GrantScope)) {
    throw new QueryDeckError(
      `elevation scope ${index} must name at least one of: ${allowed.join(", ")}`,
      "ELEVATION_SCOPE_INVALID",
      400,
    );
  }
  return entries as ElevatedScope;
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
  if (!Array.isArray(input.ops) || input.ops.length === 0) {
    throw new QueryDeckError("elevation requires at least one operation", "ELEVATION_INVALID", 400);
  }
  const validOps = validElevationOps(input.engine);
  const seenOps = new Set<string>();
  for (const op of input.ops) {
    if (typeof op !== "string" || !validOps.has(op)) {
      throw new QueryDeckError(
        `"${String(op)}" is not a valid ${input.engine} operation`,
        "ELEVATION_INVALID",
        400,
      );
    }
    if (seenOps.has(op)) {
      throw new QueryDeckError(`duplicate elevation operation "${op}"`, "ELEVATION_INVALID", 400);
    }
    seenOps.add(op);
  }
  if (input.scopes !== undefined && !Array.isArray(input.scopes)) {
    throw new QueryDeckError("elevation scopes must be an array", "ELEVATION_SCOPE_INVALID", 400);
  }
  const scopes = (input.scopes ?? []).map((scope, index) => validateScope(input.engine, scope, index));
  if (envelope.scopes.length > 0 && scopes.length === 0) {
    throw QueryDeckError.blocked(
      "this policy requires a scope for every elevation request",
      "ELEVATION_SCOPE_DENIED",
      403,
    );
  }
  for (const op of input.ops) {
    if (!envelope.enabled || (!envelope.ops.includes(op) && !envelope.ops.includes("*"))) {
      throw QueryDeckError.blocked(
        `the policy envelope does not allow elevating "${op}"`,
        "ELEVATION_NOT_ALLOWED",
        403,
      );
    }
  }
  for (const scope of scopes) {
    if (!envelopeCoversScope(envelope, scope)) {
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
  const wanted = scopes;
  const sameScopes = (a: ElevatedScope[], b: ElevatedScope[]) =>
    a.length === b.length && a.every((s, i) => JSON.stringify(s) === JSON.stringify(b[i]));
  const existing = active.find((grant) => {
    const { ops, scopes } = parseGrant(grant);
    return (
      ops.length === input.ops.length &&
      ops.every((op) => input.ops.includes(op)) &&
      sameScopes(scopes, wanted)
    );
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
