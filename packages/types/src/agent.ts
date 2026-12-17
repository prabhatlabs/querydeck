import type { AgentPolicy } from "./policy.js";
import type { Engine } from "./engine.js";

export interface AgentRow {
  id: string;
  name: string;
  token_hash: string;
  token_enc: string | null;
  created_at: string;
  revoked_at: string | null;
}

export interface AgentPublic {
  id: string;
  name: string;
  workspaceIds: string[];
  created_at: string;
  revoked: boolean;
}

/** A workspace an agent is bound to, with the engine so MCP clients can pick tools. No credentials. */
export interface AgentWorkspace {
  id: string;
  name: string;
  engine: Engine;
}

export interface CreateAgentInput {
  name: string;
  workspaceIds: string[];
}

export interface CreateAgentResponse {
  agent: AgentPublic;
  token: string;
}

/** Human-only reveal/rotate response for an agent's token. */
export interface AgentTokenResponse {
  token: string;
}

export interface EffectivePermissions {
  agent: AgentPublic;
  workspaces: Array<{
    workspace: { id: string; name: string; engine: Engine } | null;
    /** Validated policy actually enforced (defaults filled in when no row exists). */
    policy: AgentPolicy | null;
    /** Raw stored policy, or null when no explicit policy row exists (editor baseline). */
    storedPolicy: AgentPolicy | null;
    /** Binding mode for this workspace. */
    binding: { target: "primary" | "replica" };
  }>;
}
