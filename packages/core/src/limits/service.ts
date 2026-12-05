// Shared limits service (spec §9.4, §7.3). Server-side only; agents can't override.
// Effective limits = min(global caps, per-agent policy limits) — policy.limits used to
// be advertised in types/UI but never enforced anywhere.
import type { EffectiveLimits } from "@querydeck/types";
import { QueryDeckError } from "../errors.js";

export const LIMITS = {
  MAX_ROWS: 1000,
  MAX_RESULT_BYTES: 5_000_000, // ~5 MB cap per result payload
  QUERY_TIMEOUT_MS: 30_000,
  MAX_PAGE_SIZE: 500,
  RATE_LIMIT_PER_MIN: 120, // per-actor, in-memory (Phase 3: persistent)
} as const;

export function checkResultSize(jsonBytes: number): { ok: boolean; reason?: string } {
  if (jsonBytes > LIMITS.MAX_RESULT_BYTES)
    return { ok: false, reason: `result exceeds ${LIMITS.MAX_RESULT_BYTES} bytes` };
  return { ok: true };
}

export function clampPageSize(n: number): number {
  if (!Number.isFinite(n) || n < 1) return 50;
  return Math.min(Math.floor(n), LIMITS.MAX_PAGE_SIZE);
}

/** Combine per-agent policy limits with the global caps (never exceed global). */
export function effectiveLimits(policyLimits?: {
  maxRows?: number;
  maxDocs?: number;
  maxBytes?: number;
  timeoutMs?: number;
}): EffectiveLimits {
  const rows = policyLimits?.maxRows ?? policyLimits?.maxDocs ?? LIMITS.MAX_ROWS;
  return {
    maxRows: Math.min(Math.max(1, Math.floor(rows)), LIMITS.MAX_ROWS),
    maxBytes: Math.min(
      Math.max(1, Math.floor(policyLimits?.maxBytes ?? LIMITS.MAX_RESULT_BYTES)),
      LIMITS.MAX_RESULT_BYTES,
    ),
    timeoutMs: Math.min(
      Math.max(1, Math.floor(policyLimits?.timeoutMs ?? LIMITS.QUERY_TIMEOUT_MS)),
      LIMITS.QUERY_TIMEOUT_MS,
    ),
  };
}

/** Byte cap enforcement — one shared check used by every engine operation. */
export function assertResultBytes(jsonBytes: number, maxBytes: number): void {
  if (jsonBytes > maxBytes) {
    throw QueryDeckError.blocked(`result exceeds ${maxBytes} bytes limit`, "RESULT_TOO_LARGE", 413);
  }
}

export function resultBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}
