// Client-side download of query result rows using the shared export payload builder
// (same CSV escaping / formula-injection protection as the server export routes).
import { buildExportPayload } from "@querydeck/core/export";
import type { ExportFormat } from "@querydeck/types";

export function downloadResult(
  rows: Record<string, unknown>[],
  columns: string[],
  format: ExportFormat,
  name: string,
): void {
  const payload = buildExportPayload({ rows, columns, format, name, total: rows.length });
  const blob = new Blob([payload.body], { type: `${payload.contentType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = payload.filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
