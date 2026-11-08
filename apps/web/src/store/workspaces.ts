import { create } from "zustand";
import { api } from "../lib/api";
import type { WorkspacePublic, WorkspaceDetail, SslMode, Engine } from "@dbhub/types";

export type WorkspacesStatus = "idle" | "loading" | "success" | "error";

type WorkspacesState = {
  items: WorkspacePublic[];
  status: WorkspacesStatus;
  error: string | null;
  detail: Record<string, WorkspaceDetail>;
  fetch: () => Promise<void>;
  create: (input: { name: string; engine: Engine; connectionUri: string; ssl?: SslMode }) => Promise<WorkspacePublic>;
  update: (id: string, patch: { name?: string; connectionUri?: string; ssl?: SslMode }) => Promise<WorkspacePublic>;
  remove: (id: string) => Promise<void>;
  test: (id: string, connectionUri?: string, ssl?: SslMode) => Promise<{ ok: boolean; user?: string; version?: string; error?: string }>;
  loadDetail: (id: string) => Promise<WorkspaceDetail>;
  clear: () => void;
};

export const useWorkspacesStore = create<WorkspacesState>((set, get) => ({
  items: [],
  status: "idle",
  error: null,
  detail: {},

  fetch: async () => {
    set({ status: "loading", error: null });
    try {
      const items = (await api.workspaces()) ?? [];
      set({ items, status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Failed to fetch workspaces" });
    }
  },

  create: async (input) => {
    const w = await api.createWorkspace(input);
    set({ items: [w, ...get().items] });
    return w;
  },

  update: async (id, patch) => {
    const w = await api.updateWorkspace(id, patch);
    const detail = { ...get().detail };
    delete detail[id];
    set({ items: get().items.map((x) => (x.id === id ? w : x)), detail });
    return w;
  },

  remove: async (id) => {
    await api.deleteWorkspace(id);
    set({ items: get().items.filter((x) => x.id !== id) });
  },

  test: async (id, connectionUri, ssl) => {
    return api.testWorkspace(id, connectionUri, ssl as any);
  },

  loadDetail: async (id) => {
    const d = await api.workspace(id);
    set({ detail: { ...get().detail, [id]: d } });
    return d;
  },

  clear: () => set({ items: [], status: "idle", error: null, detail: {} }),
}));
