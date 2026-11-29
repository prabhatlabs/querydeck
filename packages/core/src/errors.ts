// Shared error model (spec §4.3 fail-closed). One error type across core, engines,
// MCP and the backend so HTTP status mapping and audit decisions live in ONE place.
// `blocked` marks policy/limit/safety refusals — withQueryLog records them as
// policy_decision "blocked" instead of mislabeling them "allowed".

export interface QueryDeckErrorOptions {
  blocked?: boolean;
  issues?: unknown;
}

export class QueryDeckError extends Error {
  readonly code: string;
  readonly status: number;
  readonly blocked: boolean;
  readonly issues?: unknown;

  constructor(message: string, code: string, status = 500, opts: QueryDeckErrorOptions = {}) {
    super(message);
    this.name = "QueryDeckError";
    this.code = code;
    this.status = status;
    this.blocked = opts.blocked ?? (status === 403 || status === 429);
    this.issues = opts.issues;
  }

  /** A safety/policy refusal: audited as blocked, never as an allowed failure. */
  static blocked(message: string, code: string, status = 403): QueryDeckError {
    return new QueryDeckError(message, code, status, { blocked: true });
  }
}

export function isQueryDeckError(err: unknown): err is QueryDeckError {
  return err instanceof QueryDeckError;
}

/** Normalize unknown thrown values to a message string (no secrets beyond what the driver said). */
export function errorMessage(err: unknown): string {
  return String(err instanceof Error ? err.message : err);
}
