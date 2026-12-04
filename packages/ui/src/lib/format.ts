/** Shared cell formatter for SQL rows and Mongo documents. */
export function cellText(value: unknown, nullLabel = "NULL"): string {
  if (value === null || value === undefined) return nullLabel;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
