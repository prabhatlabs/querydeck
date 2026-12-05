import { create } from "zustand";
import { api } from "../lib/api";
import type { AuthStatus } from "@querydeck/types";

export type SessionStatus = "idle" | "loading" | "authenticated" | "unauthenticated";

type AuthState = {
  status: SessionStatus;
  authStatus: AuthStatus | null;
  mustChange: boolean;
  fetchStatus: () => Promise<void>;
  loadUser: () => Promise<void>;
  login: (password: string) => Promise<{ ok: boolean; mustChange: boolean }>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ ok: boolean; mustChange: boolean }>;
  logout: () => Promise<void>;
  setMustChange: (v: boolean) => void;
};

export const useAuthStore = create<AuthState>((set) => ({
  status: "idle",
  mustChange: false,
  authStatus: null,
  fetchStatus: async () => {
    try {
      const s = await api.authStatus();
      set({ authStatus: s });
    } catch {
      /* login hint is optional — stay quiet */
    }
  },
  loadUser: async () => {
    set({ status: "loading" });
    try {
      const me = await api.me();
      set({ status: "authenticated", mustChange: !!me.mustChange });
    } catch {
      set({ status: "unauthenticated" });
    }
  },
  login: async (password) => {
    const res = await api.login(password);
    set({ status: "authenticated", mustChange: !!res.mustChange });
    return { ok: res.ok, mustChange: !!res.mustChange };
  },
  changePassword: async (currentPassword, newPassword) => {
    const res = await api.changePassword({ currentPassword, newPassword });
    set({ mustChange: !!res.mustChange });
    return { ok: res.ok, mustChange: !!res.mustChange };
  },
  logout: async () => {
    try {
      await api.logout();
    } catch {
      /* already cleared */
    }
    set({ status: "unauthenticated", mustChange: false });
  },
  setMustChange: (v) => set({ mustChange: v }),
}));
