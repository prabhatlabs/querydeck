import { create } from "zustand";
import type { AsyncStatus, ElevationGrantPublic } from "@querydeck/types";
import { api } from "../lib/api";
import { errorMessage } from "../lib/valueUtils";

type ElevationState = {
  grants: ElevationGrantPublic[];
  status: AsyncStatus;
  error: string | null;
  fetch: () => Promise<void>;
  revoke: (id: string) => Promise<void>;
  clear: () => void;
};

let requestId = 0;

export const useElevationStore = create<ElevationState>((set, get) => ({
  grants: [],
  status: "idle",
  error: null,

  fetch: async () => {
    const id = ++requestId;
    set({ status: "loading", error: null });
    try {
      const grants = await api.grants();
      if (id !== requestId) return;
      set({ grants, status: "success" });
    } catch (err) {
      if (id !== requestId) return;
      set({ status: "error", error: errorMessage(err, "Failed to load elevation grants") });
    }
  },

  revoke: async (id) => {
    await api.revokeGrant(id);
    set({ grants: get().grants.filter((item) => item.id !== id) });
  },

  clear: () => {
    requestId += 1;
    set({ grants: [], status: "idle", error: null });
  },
}));
