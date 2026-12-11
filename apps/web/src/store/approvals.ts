import { create } from "zustand";
import type { ApprovalPublic, AsyncStatus, ElevationGrantPublic } from "@querydeck/types";
import { api } from "../lib/api";
import { errorMessage } from "../lib/valueUtils";

type ApprovalsState = {
  pending: ApprovalPublic[];
  grants: ElevationGrantPublic[];
  status: AsyncStatus;
  error: string | null;
  fetch: () => Promise<void>;
  approve: (id: string) => Promise<void>;
  deny: (id: string) => Promise<void>;
  revoke: (id: string) => Promise<void>;
  clear: () => void;
};

let requestId = 0;

export const useApprovalsStore = create<ApprovalsState>((set, get) => ({
  pending: [],
  grants: [],
  status: "idle",
  error: null,

  fetch: async () => {
    const id = ++requestId;
    set({ status: "loading", error: null });
    try {
      const [pending, grants] = await Promise.all([api.approvals("pending"), api.grants()]);
      if (id !== requestId) return;
      set({ pending, grants, status: "success" });
    } catch (err) {
      if (id !== requestId) return;
      set({ status: "error", error: errorMessage(err, "Failed to load approvals") });
    }
  },

  approve: async (id) => {
    await api.approve(id);
    await get().fetch();
  },

  deny: async (id) => {
    await api.deny(id);
    set({ pending: get().pending.filter((item) => item.id !== id) });
  },

  revoke: async (id) => {
    await api.revokeGrant(id);
    set({ grants: get().grants.filter((item) => item.id !== id) });
  },

  clear: () => {
    requestId += 1;
    set({ pending: [], grants: [], status: "idle", error: null });
  },
}));
