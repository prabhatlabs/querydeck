import { create } from "zustand";
import { api } from "../lib/api";
import { errorMessage } from "../lib/valueUtils";
import type {
  AsyncStatus,
  WorkspacePublic,
  WorkspaceDetail,
  WorkspaceTestResult,
  CreateWorkspaceInput,
  UpdateWorkspaceInput,
  SslMode,
} from "@querydeck/types";

type WorkspacesState = {
  items: WorkspacePublic[];
  status: AsyncStatus;
  error: string | null;
  detail: Record<string, WorkspaceDetail>;
  fetch: () => Promise<void>;
  create: (input: CreateWorkspaceInput) => Promise<WorkspacePublic>;
  update: (id: string, patch: UpdateWorkspaceInput) => Promise<WorkspacePublic>;
  remove: (id: string) => Promise<void>;
  test: (id: string, connectionUri?: string, ssl?: SslMode) => Promise<WorkspaceTestResult>;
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
      set({ status: "error", error: errorMessage(err, "Failed to fetch workspaces") });
    }
  },

  // Mutations propagate errors — callers toast.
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

  test: (id, connectionUri, ssl) => api.testWorkspace(id, connectionUri, ssl),

  // Detail is redacted server-side (connection_uri_redacted / has_credentials).
  loadDetail: async (id) => {
    const d = await api.workspace(id);
    set({ detail: { ...get().detail, [id]: d } });
    return d;
  },

  clear: () => set({ items: [], status: "idle", error: null, detail: {} }),
}));
