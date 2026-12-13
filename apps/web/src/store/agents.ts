import { create } from "zustand";
import { api } from "../lib/api";
import { errorMessage } from "../lib/valueUtils";
import type {
  AsyncStatus,
  AgentPublic,
  CreateAgentResponse,
  EffectivePermissions,
  AgentPolicy,
} from "@querydeck/types";

type AgentsState = {
  items: AgentPublic[];
  status: AsyncStatus;
  error: string | null;
  selected: string | null;
  permissions: Record<string, EffectivePermissions>;
  loadingPermissions: Record<string, boolean>;
  fetch: () => Promise<void>;
  create: (name: string, workspaceIds: string[]) => Promise<CreateAgentResponse>;
  revoke: (id: string) => Promise<void>;
  reactivate: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  setBinding: (id: string, workspaceIds: string[]) => Promise<void>;
  loadPermissions: (id: string) => Promise<void>;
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
  loadingPermissions: {},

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

  reactivate: async (id) => {
    await api.reactivateAgent(id);
    set({ items: get().items.map((a) => (a.id === id ? { ...a, revoked: false } : a)) });
  },

  remove: async (id) => {
    await api.deleteAgent(id);
    const permissions = { ...get().permissions };
    delete permissions[id];
    set({
      items: get().items.filter((a) => a.id !== id),
      selected: get().selected === id ? null : get().selected,
      permissions,
    });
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

  setPolicy: async (id, workspaceId, policy) => {
    await api.setAgentPolicy(id, workspaceId, policy);
    // The effective view and the editor baseline both come from this one request.
    await get().loadPermissions(id);
  },

  setSelected: (id) => set({ selected: id }),

  clear: () =>
    set({
      items: [],
      status: "idle",
      error: null,
      selected: null,
      permissions: {},
      loadingPermissions: {},
    }),
}));
