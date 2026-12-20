// Client-side per-column filtering over an already-loaded result page.
// The SQL editor's result grid filters what was fetched; the table viewer
// filters server-side instead (see packages/sql/src/data/pagination.ts).

export type ColumnFilters = Record<string, string>;

/** Trimmed, non-empty filters only. */
export function activeColumnFilters(filters: ColumnFilters): [string, string][] {
  return Object.entries(filters)
    .map(([col, value]) => [col, value.trim()] as [string, string])
    .filter(([, value]) => value.length > 0);
}

/** Case-insensitive substring match per column; rows combine filters with AND. */
export function filterResultRows<T extends Record<string, unknown>>(rows: T[], filters: ColumnFilters): T[] {
  const active = activeColumnFilters(filters);
  if (active.length === 0) return rows;
  return rows.filter((row) =>
    active.every(([col, needle]) => {
      const value = row[col];
      // NULL is searchable by its literal text so users can find missing values.
      const text =
        value === null || value === undefined
          ? "null"
          : typeof value === "object"
            ? JSON.stringify(value)
            : String(value);
      return text.toLowerCase().includes(needle.toLowerCase());
    }),
  );
}
