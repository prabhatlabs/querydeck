import { create } from "zustand";
import { api } from "../lib/api";
import { errorMessage } from "../lib/valueUtils";
import type { AsyncStatus, LogListResponse, LogQuery } from "@querydeck/types";

type LogsState = {
  data: LogListResponse | null;
  status: AsyncStatus;
  error: string | null;
  filters: LogQuery;
  fetch: (query?: LogQuery) => Promise<void>;
  setFilters: (patch: LogQuery) => void;
  clear: () => void;
};

const initialFilters: LogQuery = { limit: 100 };
// Ignore stale responses when a filter changes or auto-refresh overlaps a request.
let requestId = 0;

export const useLogsStore = create<LogsState>((set, get) => ({
  data: null,
  status: "idle",
  error: null,
  filters: initialFilters,

  setFilters: (patch) => {
    const filters = { ...get().filters, ...patch };
    set({ filters });
    void get().fetch(filters);
  },

  fetch: async (query) => {
    const filters = { ...get().filters, ...query };
    const id = ++requestId;
    set({ status: "loading", error: null, filters });
    try {
      const data = await api.log(filters);
      if (id === requestId) set({ data, status: "success" });
    } catch (err) {
      if (id === requestId) {
        set({ status: "error", error: errorMessage(err, "Failed to fetch logs") });
      }
    }
  },

  clear: () => {
    requestId++;
    set({ data: null, status: "idle", error: null, filters: { ...initialFilters } });
  },
}));
