/** Local timestamp for logs, elevation grants, and saved views. */
export function formatTimestamp(
  value: string | null | undefined,
  options: Intl.DateTimeFormatOptions = { dateStyle: "short", timeStyle: "medium" },
): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, options);
}

/** Shared cell formatter for SQL rows and Mongo documents. */
export function cellText(value: unknown, nullLabel = "NULL"): string {
  if (value === null || value === undefined) return nullLabel;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
