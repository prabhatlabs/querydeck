// Shared export payloads (engine-agnostic). Both slices used to carry identical
// filename/content-type/truncation logic plus CSV escaping with identical bugs.
import type { ExportFormat, ExportPayload } from "@querydeck/types";

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = typeof v === "object" ? JSON.stringify(v) : String(v);
  // Spreadsheet formula injection: a leading =, +, -, @ (or tab/CR) can execute in
  // Excel/Sheets. Prefix with a single quote so the cell is treated as text.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(columns: string[], rows: Record<string, unknown>[]): string {
  return [columns.map(csvCell).join(","), ...rows.map((r) => columns.map((c) => csvCell(r[c])).join(","))].join("\n");
}

function safeFilename(name: string, ext: string): string {
  return `${name.replace(/[^\w.-]/g, "_")}.${ext}`;
}

/** Build the download payload both engine export services return. */
export function buildExportPayload(opts: {
  rows: Record<string, unknown>[];
  columns: string[];
  format: ExportFormat;
  name: string;
  total: number;
}): ExportPayload {
  const { rows, columns, format, name, total } = opts;
  return {
    body: format === "json" ? JSON.stringify(rows, null, 2) : toCsv(columns, rows),
    contentType: format === "json" ? "application/json" : "text/csv",
    filename: safeFilename(name, format),
    truncated: total > rows.length,
  };
}
