// Shared SQL identifier quoting (one helper — used to be duplicated as ident() /
// quoteIdent() with a third divergent variant in roles). Proper PostgreSQL quoting:
// double embedded quotes, reject empty/NUL. The old ASCII whitelist rejected legal
// identifiers (unicode, spaces, $, leading digits) and pushed users toward raw SQL.
import { QueryDeckError } from "@querydeck/core";

export function quoteIdentifier(name: string): string {
  if (typeof name !== "string" || name.length === 0 || name.includes("\0")) {
    throw new QueryDeckError(`invalid identifier: ${JSON.stringify(name)}`, "INVALID_IDENTIFIER", 400);
  }
  return `"${name.replace(/"/g, '""')}"`;
}
