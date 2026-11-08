import { create } from "zustand";
import { api } from "../lib/api";
import type { AgentPublic, CreateAgentResponse, EffectivePermissions, AgentPolicy } from "@dbhub/types";

export type AgentsStatus = "idle" | "loading" | "success" | "error";

type AgentsState = {
  items: AgentPublic[];
  status: AgentsStatus;
  error: string | null;
  selected: string | null;
  permissions: Record<string, EffectivePermissions>;
  policies: Record<string, { workspaceId: string; policy: AgentPolicy | null }[]>;
  fetch: () => Promise<void>;
  create: (name: string, workspaceIds: string[]) => Promise<CreateAgentResponse>;
  revoke: (id: string) => Promise<void>;
  setBinding: (id: string, workspaceIds: string[]) => Promise<void>;
  loadPermissions: (id: string) => Promise<void>;
  loadPolicies: (id: string) => Promise<void>;
  setPolicy: (id: string, workspaceId: string, policy: AgentPolicy) => Promise<void>;
  setSelected: (id: string | null) => void;
  clear: () => void;
};

export const useAgentsStore = create<AgentsState>((set, get) => ({
  items: [],
  status: "idle",
  error: null,
  selected: null,
  permissions: {},
  policies: {},

  fetch: async () => {
    set({ status: "loading", error: null });
    try {
      const items = (await api.agents()) ?? [];
      set({ items, status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Failed to fetch agents" });
    }
  },

  create: async (name, workspaceIds) => {
    const res = await api.createAgent({ name, workspaceIds });
    set({ items: [res.agent, ...get().items] });
    return res;
  },

  revoke: async (id) => {
    await api.revokeAgent(id);
    set({ items: get().items.filter((a) => a.id !== id) });
  },

  setBinding: async (id, workspaceIds) => {
    const a = await api.setAgentBinding(id, workspaceIds);
    set({ items: get().items.map((x) => (x.id === id ? a : x)) });
  },

  loadPermissions: async (id) => {
    const p = await api.agentPermissions(id);
    set({ permissions: { ...get().permissions, [id]: p } });
  },

  loadPolicies: async (id) => {
    const ps = await api.agentPolicies(id);
    set({ policies: { ...get().policies, [id]: ps } });
  },

  setPolicy: async (id, workspaceId, policy) => {
    await api.setAgentPolicy(id, workspaceId, policy);
    await get().loadPolicies(id);
  },

  setSelected: (id) => set({ selected: id }),

  clear: () => set({ items: [], status: "idle", error: null, selected: null, permissions: {}, policies: {} }),
}));
