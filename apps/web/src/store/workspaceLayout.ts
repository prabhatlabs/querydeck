import { create } from "zustand";
import { persist } from "zustand/middleware";

// Widths mirror the Tailwind spacing scale (16px per `w-4` unit).
const WIDTH_STEP = 16;

// Aside: w-56 = 224px (min), w-60 = 240px (default), w-200 = 800px (max).
export const ASIDE_MIN_WIDTH = 224;
export const ASIDE_DEFAULT_WIDTH = 240;
export const ASIDE_MAX_WIDTH = 800;

// Expanded row/document: w-70 = 280px (min), w-100 = 400px (default), w-200 = 800px (max).
export const DETAIL_MIN_WIDTH = 280;
export const DETAIL_DEFAULT_WIDTH = 400;
export const DETAIL_MAX_WIDTH = 800;

export function clampWidth(px: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(px)) return fallback;
  const clamped = Math.min(max, Math.max(min, Math.round(px)));
  return min + Math.round((clamped - min) / WIDTH_STEP) * WIDTH_STEP;
}

// Keyboard arrows move one step at a time; dragging snaps on release.
export function snapSizes(min: number, max: number): number[] {
  return Array.from({ length: Math.round((max - min) / WIDTH_STEP) + 1 }, (_, i) => min + i * WIDTH_STEP);
}

export const asideSnapSizes = snapSizes(ASIDE_MIN_WIDTH, ASIDE_MAX_WIDTH);
export const detailSnapSizes = snapSizes(DETAIL_MIN_WIDTH, DETAIL_MAX_WIDTH);

type AsideLayoutState = {
  asideWidth: number;
  setAsideWidth: (px: number) => void;
};

/** Persisted aside width. Each page passes its own storage key so the widths stay independent. */
export function createAsideLayoutStore(storageKey: string) {
  return create<AsideLayoutState>()(
    persist(
      (set) => ({
        asideWidth: ASIDE_DEFAULT_WIDTH,
        setAsideWidth: (px) =>
          set({ asideWidth: clampWidth(px, ASIDE_MIN_WIDTH, ASIDE_MAX_WIDTH, ASIDE_DEFAULT_WIDTH) }),
      }),
      {
        name: storageKey,
        merge: (persisted, current) => {
          const saved = persisted as Partial<AsideLayoutState> | undefined;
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
}

type WorkspaceLayoutState = {
  asideWidth: number;
  detailWidth: number;
  setAsideWidth: (px: number) => void;
  setDetailWidth: (px: number) => void;
};

export const useWorkspaceLayoutStore = create<WorkspaceLayoutState>()(
  persist(
    (set) => ({
      asideWidth: ASIDE_DEFAULT_WIDTH,
      detailWidth: DETAIL_DEFAULT_WIDTH,
      setAsideWidth: (px) => set({ asideWidth: clampWidth(px, ASIDE_MIN_WIDTH, ASIDE_MAX_WIDTH, ASIDE_DEFAULT_WIDTH) }),
      setDetailWidth: (px) =>
        set({ detailWidth: clampWidth(px, DETAIL_MIN_WIDTH, DETAIL_MAX_WIDTH, DETAIL_DEFAULT_WIDTH) }),
    }),
    {
      name: "querydeck:workspaceLayout",
      merge: (persisted, current) => {
        const saved = persisted as Partial<WorkspaceLayoutState> | undefined;
        return {
          ...current,
          asideWidth: clampWidth(
            saved?.asideWidth ?? ASIDE_DEFAULT_WIDTH,
            ASIDE_MIN_WIDTH,
            ASIDE_MAX_WIDTH,
            ASIDE_DEFAULT_WIDTH,
          ),
          detailWidth: clampWidth(
            saved?.detailWidth ?? DETAIL_DEFAULT_WIDTH,
            DETAIL_MIN_WIDTH,
            DETAIL_MAX_WIDTH,
            DETAIL_DEFAULT_WIDTH,
          ),
        };
      },
    },
  ),
);
