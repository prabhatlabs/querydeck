// Shared CSV export (engine-agnostic). Both slices used to carry identical escaping
// code with identical bugs: no spreadsheet-formula-injection escaping and unquoted
// header cells. Nested objects are JSON-stringified (schemaless Mongo documents).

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
