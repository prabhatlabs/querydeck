// Shared helpers for bulk import services (SQL + MongoDB). Imports are human-only:
// there is no MCP import tool, and services enforce that boundary as defense in depth.
import type { Actor, ImportResult } from "@querydeck/types";
import { QueryDeckError } from "./errors.js";

export function invalidImport(message: string): QueryDeckError {
  return new QueryDeckError(message, "INVALID_IMPORT", 400);
}

export function assertHumanImport(actor: Actor): void {
  if (actor.type !== "human") {
    throw QueryDeckError.blocked("bulk import is only available in the web app", "IMPORT_HUMAN_ONLY", 403);
  }
}

export function importSummary(counts: Pick<ImportResult, "inserted" | "updated" | "skipped">): string {
  const parts = [`inserted ${counts.inserted}`];
  if (counts.updated > 0) parts.push(`updated ${counts.updated}`);
  if (counts.skipped > 0) parts.push(`skipped ${counts.skipped}`);
  return parts.join(", ");
}
