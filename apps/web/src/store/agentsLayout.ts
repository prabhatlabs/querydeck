import { create } from "zustand";
import { persist } from "zustand/middleware";
import { ASIDE_DEFAULT_WIDTH, ASIDE_MAX_WIDTH, ASIDE_MIN_WIDTH, clampWidth, snapSizes } from "./workspaceLayout";

// Same range/snap behaviour as the workspace data pages, persisted independently.
export const agentsAsideSnapSizes = snapSizes(ASIDE_MIN_WIDTH, ASIDE_MAX_WIDTH);
export { ASIDE_MIN_WIDTH, ASIDE_MAX_WIDTH };

type AgentsLayoutState = {
  asideWidth: number;
  setAsideWidth: (px: number) => void;
};

export const useAgentsLayoutStore = create<AgentsLayoutState>()(
  persist(
    (set) => ({
      asideWidth: ASIDE_DEFAULT_WIDTH,
      setAsideWidth: (px) => set({ asideWidth: clampWidth(px, ASIDE_MIN_WIDTH, ASIDE_MAX_WIDTH, ASIDE_DEFAULT_WIDTH) }),
    }),
    {
      name: "querydeck:agentsLayout",
      merge: (persisted, current) => {
        const saved = persisted as Partial<AgentsLayoutState> | undefined;
        return {
          ...current,
          asideWidth: clampWidth(
            saved?.asideWidth ?? ASIDE_DEFAULT_WIDTH,
            ASIDE_MIN_WIDTH,
            ASIDE_MAX_WIDTH,
            ASIDE_DEFAULT_WIDTH,
          ),
        };
      },
    },
  ),
);
