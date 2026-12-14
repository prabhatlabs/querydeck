// Elevation grants (v3). The policy is the only gate: an agent self-serves extra
// access inside the policy's `elevated` envelope. This controller exposes the
// ACTIVE grants (so the human can see and revoke them) — there is no approval
// queue and nothing to decide.
import type { Context } from "hono";
import { QueryDeckError, listGrants, openDb, revokeGrant, toGrantPublic } from "@querydeck/core";
import { parseQuery } from "../http.js";
import { GrantListQuerySchema } from "@querydeck/types/zod";

const db = openDb();

export async function listGrantsHandler(c: Context) {
  const { agentId, workspaceId } = parseQuery(c, GrantListQuerySchema);
  const grants = listGrants(db, { agentId, workspaceId, activeOnly: true });
  return c.json(grants.map(toGrantPublic));
}

export async function revokeGrantHandler(c: Context) {
  const ok = revokeGrant(db, c.req.param("id")!);
  if (!ok) throw new QueryDeckError("grant not found or already revoked", "GRANT_NOT_FOUND", 404);
  return c.json({ revoked: true });
}
