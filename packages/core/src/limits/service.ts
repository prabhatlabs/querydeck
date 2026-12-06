// Shared limits service (spec §9.4, §7.3). Server-side only; agents can't override.
// Effective limits = min(global caps, per-agent policy limits). The same rule applies to
// rate, concurrency, cost and pagination ceilings: a policy can only lower the hard caps.
import type { EffectiveLimits } from "@querydeck/types";
import { QueryDeckError } from "../errors.js";

export const LIMITS = {
  MAX_ROWS: 1000,
  MAX_RESULT_BYTES: 5_000_000, // ~5 MB cap per result payload
  QUERY_TIMEOUT_MS: 30_000,
  MAX_PAGE_SIZE: 500,
  RATE_LIMIT_PER_MIN: 120, // per-actor
  MAX_CONCURRENT: 4, // per-agent in-flight operations
  MAX_ESTIMATED_COST: 1_000_000,
  MAX_PIPELINE_STAGES: 200,
  MAX_JSON_DEPTH: 64,
  RESULT_PAGE_TTL_MS: 15 * 60_000,
  RESULT_PAGE_MAX_ROWS: 10_000,
} as const;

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
  maxPageSize?: number;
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
    maxPageSize: Math.min(
      Math.max(1, Math.floor(policyLimits?.maxPageSize ?? LIMITS.MAX_PAGE_SIZE)),
      LIMITS.MAX_PAGE_SIZE,
    ),
  };
}

/** Per-minute ceiling for an actor (policy can only lower the global cap). */
export function effectiveRate(perMinute?: number): number {
  return Math.min(Math.max(1, Math.floor(perMinute ?? LIMITS.RATE_LIMIT_PER_MIN)), LIMITS.RATE_LIMIT_PER_MIN);
}

/** In-flight operations allowed per actor. */
export function effectiveConcurrency(concurrent?: number): number {
  return Math.min(Math.max(1, Math.floor(concurrent ?? LIMITS.MAX_CONCURRENT)), LIMITS.MAX_CONCURRENT);
}

/** Planner/execution cost ceiling (null means "no policy gate"). */
export function effectiveCostBudget(maxEstimatedCost?: number | null): number | null {
  if (maxEstimatedCost == null) return null;
  return Math.min(Math.max(1, Math.floor(maxEstimatedCost)), LIMITS.MAX_ESTIMATED_COST);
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
