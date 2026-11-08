import { create } from "zustand";
import { authApi } from "../lib/auth";

export type AuthStatus = "idle" | "loading" | "authenticated" | "unauthenticated";

type AuthState = {
  status: AuthStatus;
  mustChange: boolean;
  loadUser: () => Promise<void>;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  setMustChange: (v: boolean) => void;
};

export const useAuthStore = create<AuthState>((set) => ({
  status: "idle",
  mustChange: false,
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
  logout: async () => {
    try { await authApi.logout(); } catch { /* already cleared */ }
    set({ status: "unauthenticated", mustChange: false });
  },
  setMustChange: (v) => set({ mustChange: v }),
}));
