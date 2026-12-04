// Pure helpers for the Mongo data viewer. Keeping the computations here makes
// DocumentViewer a thin coordinator instead of a component full of inline logic.
import { compileMongoFilters, type MongoFilterRow } from "./mongoFilterUtils";

export function filterJsonFor(filters: MongoFilterRow[]): string {
  const compiled = compileMongoFilters(filters);
  return Object.keys(compiled).length > 0 ? JSON.stringify(compiled) : "{}";
}

export function fieldNames(sample: Record<string, unknown>[], docs: Record<string, unknown>[]): string[] {
  return [...new Set([
    ...sample.flatMap((doc) => Object.keys(doc)),
    ...docs.flatMap((doc) => Object.keys(doc)),
  ])].sort((a, b) => a.localeCompare(b));
}

/** _id is always kept so inline edits and detail saves can target the document. */
export function projectionForFields(fields: string[], hidden: Set<string>): string {
  if (hidden.size === 0) return "";
  const visible = [...new Set(["_id", ...fields.filter((field) => !hidden.has(field))])];
  return JSON.stringify(Object.fromEntries(visible.map((field) => [field, 1])));
}

export function initialFilterForSelection(
  docs: Record<string, unknown>[],
  selected: Set<number>,
): Record<string, unknown> | undefined {
  const selectedDocs = [...selected].map((i) => docs[i]).filter(Boolean) as Record<string, unknown>[];
  const isId = (value: unknown) => typeof value === "string" || typeof value === "number";
  if (selectedDocs.length === 1 && isId(selectedDocs[0]?._id)) {
    return { _id: selectedDocs[0]._id };
  }
  if (selectedDocs.length > 1) {
    const ids = selectedDocs.map((doc) => doc._id).filter(isId);
    if (ids.length === selectedDocs.length) return { _id: { $in: ids } };
  }
  return undefined;
}

/** Mirrors the SQL detail clamping: stay usable across result changes. */
export function clampDetailIndex(index: number | null, count: number): number | null {
  if (index === null) return null;
  if (count === 0) return -1;
  if (index === -1) return 0;
  if (index >= count) return count - 1;
  return index;
}

export function viewerPagination(limit: number, skip: number, total: number) {
  const pageSize = limit || 100;
  return {
    pageSize,
    page: Math.floor((skip || 0) / pageSize) + 1,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}
