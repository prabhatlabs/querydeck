export type ViewMode = "grid" | "list";
export type SortDir = "asc" | "desc";

export const VIEW_MODES: ViewMode[] = ["grid", "list"];
export const isViewMode = (v: string): v is ViewMode => v === "grid" || v === "list";
export const isSortDir = (v: string): v is SortDir => v === "asc" || v === "desc";
