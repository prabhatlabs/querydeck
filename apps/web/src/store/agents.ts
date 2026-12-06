import { create } from "zustand";
import { api } from "../lib/api";
import type {
  AsyncStatus,
  AgentPublic,
  CreateAgentResponse,
  EffectivePermissions,
  AgentPolicy,
} from "@querydeck/types";

type AgentPolicies = { workspaceId: string; policy: AgentPolicy | null }[];

type AgentsState = {
  items: AgentPublic[];
  status: AsyncStatus;
  error: string | null;
  selected: string | null;
  permissions: Record<string, EffectivePermissions>;
  policies: Record<string, AgentPolicies>;
  loadingPermissions: Record<string, boolean>;
  loadingPolicies: Record<string, boolean>;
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

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

export const useAgentsStore = create<AgentsState>((set, get) => ({
  items: [],
  status: "idle",
  error: null,
  selected: null,
  permissions: {},
  policies: {},
  loadingPermissions: {},
  loadingPolicies: {},

  fetch: async () => {
    set({ status: "loading", error: null });
    try {
      const items = (await api.agents()) ?? [];
      set({ items, status: "success" });
    } catch (err) {
      set({ status: "error", error: errorMessage(err, "Failed to fetch agents") });
    }
  },

  // Mutations propagate errors — callers toast.
  create: async (name, workspaceIds) => {
    const res = await api.createAgent({ name, workspaceIds });
    set({ items: [res.agent, ...get().items] });
    return res;
  },

  revoke: async (id) => {
    await api.revokeAgent(id);
    // Keep revoked profiles in the list so their status remains visible (access is denied server-side).
    set({ items: get().items.map((a) => (a.id === id ? { ...a, revoked: true } : a)) });
  },

  setBinding: async (id, workspaceIds) => {
    const a = await api.setAgentBinding(id, workspaceIds);
    set({ items: get().items.map((x) => (x.id === id ? a : x)) });
  },

  // Per-id guards: concurrent renders must not storm the same request.
  loadPermissions: async (id) => {
    if (get().loadingPermissions[id]) return;
    set({ loadingPermissions: { ...get().loadingPermissions, [id]: true } });
    try {
      const p = await api.agentPermissions(id);
      set({ permissions: { ...get().permissions, [id]: p } });
    } catch (err) {
      set({ error: errorMessage(err, "Failed to load permissions") });
    } finally {
      set({ loadingPermissions: { ...get().loadingPermissions, [id]: false } });
    }
  },

  loadPolicies: async (id) => {
    if (get().loadingPolicies[id]) return;
    set({ loadingPolicies: { ...get().loadingPolicies, [id]: true } });
    try {
      const ps = await api.agentPolicies(id);
      set({ policies: { ...get().policies, [id]: ps } });
    } catch (err) {
      set({ error: errorMessage(err, "Failed to load policies") });
    } finally {
      set({ loadingPolicies: { ...get().loadingPolicies, [id]: false } });
    }
  },

  setPolicy: async (id, workspaceId, policy) => {
    await api.setAgentPolicy(id, workspaceId, policy);
    await get().loadPolicies(id);
  },

  setSelected: (id) => set({ selected: id }),

  clear: () =>
    set({
      items: [],
      status: "idle",
      error: null,
      selected: null,
      permissions: {},
      policies: {},
      loadingPermissions: {},
      loadingPolicies: {},
    }),
}));
