import { create } from "zustand";
import type { AsyncStatus, SavedViewPublic } from "@querydeck/types";
import { api } from "../lib/api";
import { errorMessage } from "../lib/valueUtils";

type ViewsState = {
  items: SavedViewPublic[];
  status: AsyncStatus;
  error: string | null;
  selected: string | null;
  fetch: () => Promise<void>;
  create: (input: Parameters<typeof api.createView>[0]) => Promise<SavedViewPublic>;
  update: (id: string, patch: Parameters<typeof api.updateView>[1]) => Promise<SavedViewPublic>;
  remove: (id: string) => Promise<void>;
  setSelected: (id: string | null) => void;
  clear: () => void;
};

let requestId = 0;

export const useViewsStore = create<ViewsState>((set, get) => ({
  items: [],
  status: "idle",
  error: null,
  selected: null,

  fetch: async () => {
    const id = ++requestId;
    set({ status: "loading", error: null });
    try {
      const items = (await api.views()) ?? [];
      if (id !== requestId) return;
      const selected = get().selected;
      set({
        items,
        status: "success",
        selected: selected && items.some((view) => view.id === selected) ? selected : null,
      });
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
    set({
      items: get().items.filter((item) => item.id !== id),
      selected: get().selected === id ? null : get().selected,
    });
  },

  setSelected: (id) => set({ selected: id }),

  clear: () => {
    requestId += 1;
    set({ items: [], status: "idle", error: null, selected: null });
  },
}));
