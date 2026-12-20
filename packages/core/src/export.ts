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

export interface ExportStream {
  body: ReadableStream<Uint8Array>;
  contentType: string;
  filename: string;
}

/**
 * Stream an export row by row (no in-memory result). CSV needs its columns up front;
 * JSON is written as one array. `onDone` runs exactly once: on completion, on a source
 * error, or when the client cancels the download.
 */
export function streamExport(opts: {
  rows: AsyncIterable<Record<string, unknown>>;
  columns: string[];
  format: ExportFormat;
  name: string;
  onDone?: (outcome: { rows: number; error?: unknown }) => void;
}): ExportStream {
  const encoder = new TextEncoder();
  const iterator = opts.rows[Symbol.asyncIterator]();
  let count = 0;
  let finished = false;
  const finish = (error?: unknown) => {
    if (finished) return;
    finished = true;
    opts.onDone?.({ rows: count, error });
  };
  const json = opts.format === "json";
  const body = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        if (!json) controller.enqueue(encoder.encode(`${opts.columns.map(csvCell).join(",")}\n`));
        else controller.enqueue(encoder.encode("["));
      },
      async pull(controller) {
        try {
          const next = await iterator.next();
          if (next.done) {
            if (json) controller.enqueue(encoder.encode(count > 0 ? "\n]\n" : "]\n"));
            finish();
            controller.close();
            return;
          }
          count += 1;
          const line = json
            ? `${count > 1 ? ",\n" : "\n"}${JSON.stringify(next.value)}`
            : `${opts.columns.map((c) => csvCell(next.value[c])).join(",")}\n`;
          controller.enqueue(encoder.encode(line));
        } catch (err) {
          finish(err);
          controller.error(err);
        }
      },
      async cancel() {
        finish(new Error("export canceled by client"));
        await iterator.return?.(undefined);
      },
    },
    { highWaterMark: 0 },
  );
  const { contentType, filename } = payloadMeta(opts.name, opts.format);
  return { body, contentType, filename };
}

function payloadMeta(name: string, format: ExportFormat): { contentType: string; filename: string } {
  return {
    contentType: format === "json" ? "application/json" : "text/csv",
    filename: safeFilename(name, format),
  };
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
