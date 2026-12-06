// Per-actor rate limiting (in-memory, spec §9.4).
const rate = new Map<string, number[]>();

export function checkRateLimit(actorId: string, perMinute = 120): boolean {
  const now = Date.now();
  const hits = (rate.get(actorId) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= perMinute) return false;
  hits.push(now);
  rate.set(actorId, hits);
  return true;
}
