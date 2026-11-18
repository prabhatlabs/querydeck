export type ViewMode = "grid" | "list";
export type SortDir = "asc" | "desc";

/** Shared async-operation status for UI stores. */
export type AsyncStatus = "idle" | "loading" | "success" | "error";

export const VIEW_MODES: ViewMode[] = ["grid", "list"];
export const isViewMode = (v: string): v is ViewMode => v === "grid" || v === "list";
export const isSortDir = (v: string): v is SortDir => v === "asc" || v === "desc";
