// In-memory per-actor concurrency limiter (spec §9.4). A policy can only lower the
// global ceiling; the slot is held for the whole operation and always released.
import { QueryDeckError } from "../errors.js";

const inflight = new Map<string, number>();

export async function withActorSlot<T>(actorId: string, limit: number, fn: () => Promise<T>): Promise<T> {
  const current = inflight.get(actorId) ?? 0;
  if (current >= limit) {
    throw QueryDeckError.blocked(
      `too many concurrent operations (${limit} max) — wait for one to finish`,
      "CONCURRENCY_LIMITED",
      429,
    );
  }
  inflight.set(actorId, current + 1);
  try {
    return await fn();
  } finally {
    const next = (inflight.get(actorId) ?? 1) - 1;
    if (next <= 0) inflight.delete(actorId);
    else inflight.set(actorId, next);
  }
}

/** Test helper. */
export function resetConcurrency(): void {
  inflight.clear();
}
