import type { ElevatedScope } from "@querydeck/types";

/** Name for an id, falling back to the id when it is not in the list. */
export function lookupName(items: { id: string; name: string }[], id: string | null | undefined): string {
  if (!id) return "—";
  return items.find((item) => item.id === id)?.name ?? id;
}

/** Human-readable lines for a scope list ("schema.table", "db.collection", ...). */
export function scopeLines(scopes: unknown): string[] {
  if (!Array.isArray(scopes)) return [];
  const lines: string[] = [];
  for (const item of scopes) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const line = Object.entries(item as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined && entry !== "")
      .map(([key, entry]) => `${key}: ${String(entry)}`)
      .join(" · ");
    if (line) lines.push(line);
  }
  return lines;
}

/** The scope entries of a policy envelope, for the editor. */
export function scopeEntries(scopes: unknown): ElevatedScope[] {
  if (!Array.isArray(scopes)) return [];
  return scopes.filter((item): item is ElevatedScope => !!item && typeof item === "object" && !Array.isArray(item));
}

const SOON_MS = 10 * 60 * 1000;

/** True when the timestamp is within 10 minutes (or already past). */
export function isExpiringSoon(value: string | null | undefined): boolean {
  if (!value) return false;
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return false;
  const delta = time - Date.now();
  return delta >= 0 && delta <= SOON_MS;
}

/** Whole minutes until the timestamp, floored at zero. */
export function minutesUntil(value: string | null | undefined): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return null;
  return Math.max(0, Math.floor((time - Date.now()) / 60000));
}

/** Compact duration for a TTL in seconds ("15 minutes", "1 hour"). */
export function formatTtl(seconds: number): string {
  if (seconds % 3600 === 0) {
    const hours = seconds / 3600;
    return `${hours} hour${hours === 1 ? "" : "s"}`;
  }
  if (seconds % 60 === 0) {
    const minutes = seconds / 60;
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }
  return `${seconds} seconds`;
}
