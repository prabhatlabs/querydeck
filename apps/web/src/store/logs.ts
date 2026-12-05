import { create } from "zustand";
import { api } from "../lib/api";
import type { AsyncStatus, LogListResponse } from "@querydeck/types";

type LogsState = {
  data: LogListResponse | null;
  status: AsyncStatus;
  error: string | null;
  limit: number;
  actor: string | undefined;
  fetch: (limit?: number, actor?: string) => Promise<void>;
  setActor: (actor?: string) => void;
  clear: () => void;
};

export const useLogsStore = create<LogsState>((set, get) => ({
  data: null,
  status: "idle",
  error: null,
  limit: 100,
  actor: undefined,

  setActor: (actor) => set({ actor }),

  fetch: async (limit, actor) => {
    const l = limit ?? get().limit;
    const a = actor ?? get().actor;
    set({ status: "loading", error: null, limit: l, actor: a });
    try {
      const data = await api.log(l, a);
      set({ data, status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Failed to fetch logs" });
    }
  },

  clear: () => set({ data: null, status: "idle", error: null, actor: undefined }),
}));
