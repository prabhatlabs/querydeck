// Structure tab helpers for schemaless collections: field shapes are inferred
// from a small sample, not declared in a catalogue like SQL columns.

export interface InferredField {
  name: string;
  types: string[];
  count: number;
}

export function inferMongoType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (value instanceof Date) return "date";
  if (typeof value === "object") return "object";
  return typeof value;
}

export function inferFieldsFromSample(sample: Record<string, unknown>[]): InferredField[] {
  const fields = new Map<string, { types: Set<string>; count: number }>();
  for (const doc of sample) {
    if (!doc || typeof doc !== "object") continue;
    for (const [name, value] of Object.entries(doc)) {
      const current = fields.get(name) ?? { types: new Set<string>(), count: 0 };
      current.types.add(inferMongoType(value));
      current.count += 1;
      fields.set(name, current);
    }
  }
  return [...fields.entries()]
    .map(([name, info]) => ({ name, types: [...info.types].sort(), count: info.count }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}
