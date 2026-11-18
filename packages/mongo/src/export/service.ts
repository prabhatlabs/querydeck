// Collection export helpers (spec §7.1 parity with SQL CSV/JSON export).
// Documents are schemaless, so CSV columns are the first-seen union of top-level
// keys; nested values are JSON-stringified, missing keys become empty cells.

/** Ordered union of top-level keys across documents (first-seen order). */
export function docColumns(docs: Record<string, unknown>[]): string[] {
  const cols: string[] = [];
  for (const d of docs) {
    for (const k of Object.keys(d)) if (!cols.includes(k)) cols.push(k);
  }
  return cols;
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Heterogeneous documents → CSV rows aligned to `columns`. */
export function docsToCsv(columns: string[], docs: Record<string, unknown>[]): string {
  return [columns.join(","), ...docs.map((d) => columns.map((c) => csvCell(d[c])).join(","))].join("\n");
}
