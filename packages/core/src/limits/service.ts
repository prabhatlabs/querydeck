// Shared limits service (spec §9.4, §7.3). Server-side only; agents can't override.
export const LIMITS = {
  MAX_ROWS: 1000,
  MAX_RESULT_BYTES: 5_000_000, // ~5 MB cap per result payload
  QUERY_TIMEOUT_MS: 30_000,
  MAX_PAGE_SIZE: 200,
  RATE_LIMIT_PER_MIN: 120, // per-actor, in-memory (Phase 3: persistent)
} as const;

export function checkResultSize(jsonBytes: number): { ok: boolean; reason?: string } {
  if (jsonBytes > LIMITS.MAX_RESULT_BYTES) return { ok: false, reason: `result exceeds ${LIMITS.MAX_RESULT_BYTES} bytes` };
  return { ok: true };
}

export function clampPageSize(n: number): number {
  if (!Number.isFinite(n) || n < 1) return 50;
  return Math.min(Math.floor(n), LIMITS.MAX_PAGE_SIZE);
}
