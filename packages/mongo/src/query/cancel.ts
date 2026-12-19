// In-flight Mongo operation registry for user-initiated cancellation.
// Each entry is an AbortController whose signal is handed to the driver; cancel
// aborts it, the driver stops the operation, and the caller reports QUERY_CANCELED.
import { QueryDeckError } from "@querydeck/core";

const running = new Map<string, AbortController>();

/** Register a running operation; returns an unregister function for the finally block. */
export function registerCancelableOperation(requestId: string, controller: AbortController): () => void {
  running.set(requestId, controller);
  return () => {
    if (running.get(requestId) === controller) running.delete(requestId);
  };
}

/** Abort the running operation. Returns false when nothing is running under this id. */
export function cancelMongoQuery(requestId: string): boolean {
  const controller = running.get(requestId);
  if (!controller) return false;
  controller.abort(new Error("query canceled by user"));
  return true;
}

/**
 * Run one driver operation under an optional request id. The signal is passed
 * to the driver when a request id is present; an abort is reported as a clean
 * QUERY_CANCELED error instead of the driver's abort internals.
 */
export async function withCancelable<T>(
  requestId: string | undefined,
  fn: (signal: AbortSignal | undefined) => Promise<T>,
): Promise<T> {
  if (!requestId) return fn(undefined);
  const controller = new AbortController();
  const unregister = registerCancelableOperation(requestId, controller);
  try {
    return await fn(controller.signal);
  } catch (err) {
    if (controller.signal.aborted) {
      throw new QueryDeckError("query canceled by user", "QUERY_CANCELED", 499);
    }
    throw err;
  } finally {
    unregister();
  }
}
