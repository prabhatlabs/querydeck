/**
 * One in-flight request owner: `next()` aborts the previous request and returns its
 * id/signal, and `isCurrent(id)` tells a late response whether it may still write state.
 * Shared by the SQL data and Mongo find stores (the same pattern was copied twice).
 */
export interface LatestRequest {
  next(): { id: number; signal: AbortSignal };
  isCurrent(id: number): boolean;
  abort(): void;
}

export function createLatestRequest(): LatestRequest {
  let seq = 0;
  let controller: AbortController | null = null;

  return {
    next() {
      seq += 1;
      controller?.abort();
      controller = new AbortController();
      return { id: seq, signal: controller.signal };
    },
    isCurrent(id) {
      return id === seq;
    },
    abort() {
      seq += 1;
      controller?.abort();
      controller = null;
    },
  };
}
