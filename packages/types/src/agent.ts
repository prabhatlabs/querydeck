import type { AgentPolicy } from "./policy.js";
import type { Engine } from "./engine.js";

export interface AgentRow {
  id: string;
  name: string;
  token_hash: string;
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

export interface CreateAgentInput {
  name: string;
  workspaceIds: string[];
}

export interface CreateAgentResponse {
  agent: AgentPublic;
  token: string;
}

export interface EffectivePermissions {
  agent: AgentPublic;
  workspaces: Array<{
    workspace: { id: string; name: string; engine: Engine } | null;
    policy: AgentPolicy | null;
  }>;
}
