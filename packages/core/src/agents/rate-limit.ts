// Per-actor rate limiting (in-memory, spec §9.4). Buckets are per actor and, when a
// key is supplied, per operation ("mongo:write", "sql:export", …).
const rate = new Map<string, number[]>();

export function checkRateLimit(actorId: string, perMinute = 120, key?: string): boolean {
  const bucket = key ? `${actorId}:${key}` : actorId;
  const now = Date.now();
  const hits = (rate.get(bucket) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= perMinute) return false;
  hits.push(now);
  rate.set(bucket, hits);
  return true;
}

/** Test helper. */
export function resetRateLimits(): void {
  rate.clear();
}
