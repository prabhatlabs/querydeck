// Per-operation audit context (v3). The policy guard runs INSIDE the logged
// operation, so it cannot pass a flag to the logger through the call signature.
// This scoped context lets the guard mark the operation as break-glass (it was
// authorised by an elevation grant rather than the base policy) and the log
// writer read that mark when it writes the single audit entry.
//
// AsyncLocalStorage keeps the context correct across awaits and concurrent
// requests — a plain module variable would leak between them.
import { AsyncLocalStorage } from "node:async_hooks";

export interface AuditContext {
  /** The operation was authorised by an elevation grant, not by the base policy. */
  elevated: boolean;
}

const storage = new AsyncLocalStorage<AuditContext>();

/** A fresh audit context for one operation. */
export function createAuditContext(): AuditContext {
  return { elevated: false };
}

/** Run an operation with the given audit context. */
export function runWithAuditContext<T>(ctx: AuditContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

/** Mark the running operation as break-glass. Safe to call outside a context. */
export function markElevated(): void {
  const ctx = storage.getStore();
  if (ctx) ctx.elevated = true;
}

/**
 * Per-call marker used by MCP wrappers to detect whether a service wrote its own
 * audit row. Unlike a query_log COUNT probe, an AsyncLocalStorage marker cannot
 * observe concurrent requests and does not require a table scan on every call.
 */
const callAuditStorage = new AsyncLocalStorage<{ logged: boolean }>();

export interface CallAuditMarker {
  logged: boolean;
}

export function createCallAuditMarker(): CallAuditMarker {
  return { logged: false };
}

export function runWithCallAuditMarker<T>(marker: CallAuditMarker, fn: () => T): T {
  return callAuditStorage.run(marker, fn);
}

/** Called by logQuery so the enclosing call knows its audit row was written. */
export function markCallLogged(): void {
  const marker = callAuditStorage.getStore();
  if (marker) marker.logged = true;
}
