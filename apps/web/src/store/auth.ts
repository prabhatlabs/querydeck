import { create } from "zustand";
import { authApi } from "../lib/auth";
import type { AuthStatus as AuthStatusResp } from "@dbhub/types";

export type AuthStatus = "idle" | "loading" | "authenticated" | "unauthenticated";

type AuthState = {
  status: AuthStatus;
  authStatus: AuthStatusResp | null;
  fetchStatus: () => Promise<void>;
  mustChange: boolean;
  loadUser: () => Promise<void>;
  refresh: () => Promise<void>;
  login: (password: string) => Promise<{ ok: boolean; mustChange: boolean }>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ ok: boolean; mustChange: boolean }>;
  logout: () => Promise<void>;
  setMustChange: (v: boolean) => void;
};

export const useAuthStore = create<AuthState>((set) => ({
  status: "idle",
  mustChange: false,
  authStatus: null,
  fetchStatus: async () => { try { const s = await authApi.status(); set({ authStatus: s }); } catch { /* ignore */ } },
  loadUser: async () => {
    set({ status: "loading" });
    try {
      const me = await authApi.me();
      set({ status: "authenticated", mustChange: !!me.mustChange });
    } catch {
      set({ status: "unauthenticated" });
    }
  },
  refresh: async () => {
    try {
      const me = await authApi.me();
      set({ status: "authenticated", mustChange: !!me.mustChange });
    } catch {
      set({ status: "unauthenticated" });
    }
  },
  login: async (password) => {
    const res = await authApi.login(password);
    set({ status: "authenticated", mustChange: !!res.mustChange });
    return { ok: res.ok, mustChange: !!res.mustChange };
  },
  changePassword: async (currentPassword, newPassword) => {
    const res = await authApi.changePassword(currentPassword, newPassword);
    set({ mustChange: !!res.mustChange });
    return { ok: res.ok, mustChange: !!res.mustChange };
  },
  logout: async () => {
    try { await authApi.logout(); } catch { /* already cleared */ }
    set({ status: "unauthenticated", mustChange: false });
  },
  setMustChange: (v) => set({ mustChange: v }),
}));
