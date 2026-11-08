import { create } from "zustand";
import { api } from "../lib/api";
import type { LogListResponse, LogRow } from "@dbhub/types";

export type LogsStatus = "idle" | "loading" | "success" | "error";

type LogsState = {
  data: LogListResponse | null;
  status: LogsStatus;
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
    set({ status: "loading", error: null, limit: l });
    try {
      const data = await api.log(l, a);
      set({ data, status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Failed to fetch logs" });
    }
  },

  clear: () => set({ data: null, status: "idle", error: null }),
}));
