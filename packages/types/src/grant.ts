// Elevation grants (v2). A grant is a TIME-BOXED capability minted under the
// policy's `elevated` envelope. The policy is the only gate: there is no
// approval queue and no human decision.
//
// The envelope decides WHAT may be elevated (ops, scopes, TTL). The grant row
// records WHEN it was minted and until when it expires. Enforcement re-checks
// the envelope at use time, so narrowing the policy revokes live elevation.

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
