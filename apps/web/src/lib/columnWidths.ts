// Per-table column widths for the SQL data grid. Pure helpers only; the
// component owns localStorage so these stay trivially testable.

export const DEFAULT_COLUMN_WIDTH = 200;
export const MIN_COLUMN_WIDTH = 80;
export const MAX_COLUMN_WIDTH = 800;

/** Keep a width inside the usable range; non-finite input falls back to the default. */
export function clampColumnWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_COLUMN_WIDTH;
  return Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width)));
}

/** localStorage key for one table's remembered widths. */
export function columnWidthsKey(workspaceId: string, schema: string, table: string): string {
  return `querydeck:column-widths:${workspaceId}:${schema}.${table}`;
}

/** Parse a stored widths blob, dropping malformed entries instead of failing. */
export function parseColumnWidths(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [column, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "number" && Number.isFinite(value)) out[column] = clampColumnWidth(value);
    }
    return out;
  } catch {
    return {};
  }
}

export function serializeColumnWidths(widths: Record<string, number>): string {
  return JSON.stringify(widths);
}

/** Immutable setter used while dragging. */
export function withColumnWidth(
  widths: Record<string, number>,
  column: string,
  width: number,
): Record<string, number> {
  return { ...widths, [column]: clampColumnWidth(width) };
}
