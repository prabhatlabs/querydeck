import type { ApprovalPublic } from "@querydeck/types";

const SOON_MS = 10 * 60 * 1000;

export function lookupName(items: { id: string; name: string }[], id: string | null | undefined): string {
  if (!id) return "—";
  return items.find((item) => item.id === id)?.name ?? id;
}

export function kindLabel(kind: ApprovalPublic["kind"]): string {
  if (kind === "bind") return "Workspace binding";
  if (kind === "elevate") return "Elevated access";
  return "Write confirmation";
}

export function kindShort(kind: ApprovalPublic["kind"]): string {
  if (kind === "bind") return "Bind";
  if (kind === "elevate") return "Elevate";
  return "Write";
}

export function payloadRecord(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  return payload as Record<string, unknown>;
}

export function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function scopeLines(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const lines: string[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const line = Object.entries(item as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined && entry !== "")
      .map(([key, entry]) => `${key}: ${String(entry)}`)
      .join(" · ");
    if (line) lines.push(line);
  }
  return lines;
}

export function requestReason(approval: ApprovalPublic): string | null {
  const record = payloadRecord(approval.payload);
  if (typeof record?.reason === "string" && record.reason.trim()) return record.reason.trim();
  if (approval.reason?.trim()) return approval.reason.trim();
  return null;
}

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

export function isExpiringSoon(value: string | null | undefined): boolean {
  if (!value) return false;
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return false;
  const delta = time - Date.now();
  return delta >= 0 && delta <= SOON_MS;
}
