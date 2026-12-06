// Per-operation SQL session settings derived from the agent policy. Applied with
// set_config(..., true) inside a transaction so they cannot leak to pooled connections.
import type { SqlPolicy } from "@querydeck/types";

export interface SqlSessionSettings {
  idleInTransactionMs?: number;
  workMem?: string;
  parallelWorkers?: number;
  searchPath?: string;
}

export function sessionFromPolicy(policy: SqlPolicy): SqlSessionSettings {
  const p = policy.sql.performance;
  return {
    idleInTransactionMs: p.idleInTransactionMs,
    workMem: `${Math.max(1, Math.floor(p.workMemMb))}MB`,
    parallelWorkers: p.parallelWorkers,
    searchPath: p.searchPath.length > 0 ? p.searchPath.join(", ") : undefined,
  };
}

export function hasSessionSettings(settings: SqlSessionSettings | undefined): boolean {
  return !!(
    settings &&
    (settings.idleInTransactionMs !== undefined ||
      settings.workMem !== undefined ||
      settings.parallelWorkers !== undefined ||
      settings.searchPath !== undefined)
  );
}
