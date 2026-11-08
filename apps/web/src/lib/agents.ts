import { api } from "./api";
import type { AgentPublic, CreateAgentResponse, EffectivePermissions, SqlPolicy, MongoPolicy } from "@dbhub/types";

export type { AgentPublic as AgentInfo } from "@dbhub/types";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { headers: { "Content-Type": "application/json" }, ...init });
  if (!r.ok) { const b = await r.json().catch(() => ({} as any)); throw new Error((b as any).error ?? `request failed: ${r.status}`); }
  return r.json();
}

export const agentsApi = {
  workspaces: api.workspaces,
  list: () => req<AgentPublic[]>("/api/agents"),
  create: (b: { name: string; workspaceIds: string[] }) => req<CreateAgentResponse>("/api/agents", { method: "POST", body: JSON.stringify(b) }),
  revoke: (id: string) => req<{ revoked: boolean }>(`/api/agents/${id}/revoke`, { method: "POST" }),
  binding: (id: string, workspaceIds: string[]) => req<AgentPublic>(`/api/agents/${id}/binding`, { method: "PUT", body: JSON.stringify({ workspaceIds }) }),
  permissions: (id: string) => req<EffectivePermissions>(`/api/agents/${id}/permissions`),
  policies: (id: string) => req<{ workspaceId: string; policy: SqlPolicy | MongoPolicy | null }[]>(`/api/agents/${id}/policies`),
  setPolicy: (id: string, workspaceId: string, policy: SqlPolicy | MongoPolicy) => req<{ ok: boolean }>(`/api/agents/${id}/policies/${workspaceId}`, { method: "PUT", body: JSON.stringify(policy) }),
};
