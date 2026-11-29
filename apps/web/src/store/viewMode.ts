import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ViewMode } from "@querydeck/types";

type ViewModeState = { mode: ViewMode; setMode: (m: ViewMode) => void };

export const useViewModeStore = create<ViewModeState>()(
  persist(
    (set) => ({ mode: "grid", setMode: (mode) => set({ mode }) }),
    { name: "querydeck:viewMode" },
  ),
);
