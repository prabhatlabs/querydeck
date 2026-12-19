// In-flight SQL query registry for user-initiated cancellation.
// Each entry is the driver's own cancel handle (postgres.js PendingQuery.cancel),
// registered only while the statement is running. Cancellation is best effort:
// the statement may already have finished, and the server's statement_timeout
// remains the hard stop.
const running = new Map<string, () => void>();
// Request ids the user asked to cancel. Lets the executor report "canceled by
// user" instead of the driver's generic timeout-style 57014 error.
const canceled = new Set<string>();

/** Register a running query; returns an unregister function for the finally block. */
export function registerCancelableQuery(requestId: string, cancel: () => void): () => void {
  running.set(requestId, cancel);
  return () => {
    if (running.get(requestId) === cancel) running.delete(requestId);
  };
}

/** Ask the running statement to stop. Returns false when nothing is running under this id. */
export function cancelSqlQuery(requestId: string): boolean {
  const cancel = running.get(requestId);
  if (!cancel) return false;
  canceled.add(requestId);
  cancel();
  return true;
}

/** True once if the user canceled this request; clears the marker either way. */
export function consumeCanceled(requestId: string): boolean {
  const was = canceled.delete(requestId);
  return was;
}
