import { create } from "zustand";
import type { AsyncStatus, SavedViewPublic } from "@querydeck/types";
import { api } from "../lib/api";
import { errorMessage } from "../lib/valueUtils";

/** The outcome of the last run of a view, kept per view so it survives navigation. */
export type ViewRunResult = {
  result: unknown;
  summary: string | null;
};

type ViewsState = {
  items: SavedViewPublic[];
  status: AsyncStatus;
  error: string | null;
  /** Last run per view id — the run result outlives the route that produced it. */
  results: Record<string, ViewRunResult>;
  fetch: () => Promise<void>;
  create: (input: Parameters<typeof api.createView>[0]) => Promise<SavedViewPublic>;
  update: (id: string, patch: Parameters<typeof api.updateView>[1]) => Promise<SavedViewPublic>;
  remove: (id: string) => Promise<void>;
  setResult: (id: string, result: unknown, summary: string | null) => void;
  clear: () => void;
};

let requestId = 0;

export const useViewsStore = create<ViewsState>((set, get) => ({
  items: [],
  status: "idle",
  error: null,
  results: {},

  fetch: async () => {
    const id = ++requestId;
    set({ status: "loading", error: null });
    try {
      const items = (await api.views()) ?? [];
      if (id !== requestId) return;
      set({ items, status: "success" });
    } catch (err) {
      if (id !== requestId) return;
      set({ status: "error", error: errorMessage(err, "Failed to load saved views") });
    }
  },

  create: async (input) => {
    const view = await api.createView(input);
    set({ items: [...get().items, view].sort((a, b) => a.name.localeCompare(b.name)) });
    return view;
  },

  update: async (id, patch) => {
    const view = await api.updateView(id, patch);
    set({
      items: get()
        .items.map((item) => (item.id === id ? view : item))
        .sort((a, b) => a.name.localeCompare(b.name)),
    });
    return view;
  },

  remove: async (id) => {
    await api.deleteView(id);
    const results = { ...get().results };
    delete results[id];
    set({ items: get().items.filter((item) => item.id !== id), results });
  },

  setResult: (id, result, summary) => set({ results: { ...get().results, [id]: { result, summary } } }),

  clear: () => {
    requestId += 1;
    set({ items: [], status: "idle", error: null, results: {} });
  },
}));
