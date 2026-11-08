import { api, type Workspace } from "./api";

export interface AgentInfo { id: string; name: string; workspaceIds: string[]; created_at: string; revoked: boolean }

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { headers: { "Content-Type": "application/json" }, ...init });
  if (!r.ok) { const b = await r.json().catch(() => ({})); throw new Error((b as any).error ?? `request failed: ${r.status}`); }
  return r.json();
}

export const agentsApi = {
  workspaces: api.workspaces,
  list: () => req<AgentInfo[]>("/api/agents"),
  create: (b: { name: string; workspaceIds: string[] }) => req<{ agent: AgentInfo; token: string }>("/api/agents", { method: "POST", body: JSON.stringify(b) }),
  revoke: (id: string) => req<{ revoked: boolean }>(`/api/agents/${id}/revoke`, { method: "POST" }),
  binding: (id: string, workspaceIds: string[]) => req<AgentInfo>(`/api/agents/${id}/binding`, { method: "PUT", body: JSON.stringify({ workspaceIds }) }),
  permissions: (id: string) => req<any>(`/api/agents/${id}/permissions`),
  policies: (id: string) => req<{ workspaceId: string; policy: any }[]>(`/api/agents/${id}/policies`),
  setPolicy: (id: string, workspaceId: string, policy: any) => req<{ ok: boolean }>(`/api/agents/${id}/policies/${workspaceId}`, { method: "PUT", body: JSON.stringify(policy) }),
};
