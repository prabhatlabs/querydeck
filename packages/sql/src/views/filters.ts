// SQL filter compilation for saved views (`sql-table`'s `filters` array). Every clause
// is parameterized: identifiers are quoted, operators come from a fixed enum, and
// values are always bound — never interpolated into SQL text.
import { QueryDeckError, assertValidSqlFilters } from "@querydeck/core";
import type { SqlViewFilter, SqlViewFilterOp } from "@querydeck/types";
import { quoteIdentifier } from "../ident.js";

function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, "\\$&");
}

function likePattern(op: "contains" | "starts_with" | "ends_with", value: string): string {
  const escaped = escapeLike(value);
  if (op === "contains") return `%${escaped}%`;
  if (op === "starts_with") return `${escaped}%`;
  return `%${escaped}`;
}

function scalarText(value: unknown, index: number, op: SqlViewFilterOp): string {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  throw new QueryDeckError(`filters[${index}] (${op}) requires a scalar value`, "VIEW_INVALID", 400);
}

/**
 * Compile `filters` to AND-combined parameterized clauses. `startIndex` is the number of
 * bound parameters already used (so `$n` numbering continues from the caller's values).
 */
export function compileSqlFilters(
  filters: SqlViewFilter[] | undefined,
  resolveValue: (raw: unknown) => unknown,
  startIndex = 0,
): { clauses: string[]; values: unknown[] } {
  const list = filters ?? [];
  assertValidSqlFilters(list);
  const clauses: string[] = [];
  const values: unknown[] = [];
  const bind = (value: unknown): string => {
    values.push(value);
    return `$${startIndex + values.length}`;
  };

  list.forEach((filter, index) => {
    const column = quoteIdentifier(filter.column);
    switch (filter.op) {
      case "eq":
        clauses.push(`${column} = ${bind(resolveValue(filter.value))}`);
        break;
      case "ne":
        clauses.push(`${column} <> ${bind(resolveValue(filter.value))}`);
        break;
      case "lt":
        clauses.push(`${column} < ${bind(resolveValue(filter.value))}`);
        break;
      case "lte":
        clauses.push(`${column} <= ${bind(resolveValue(filter.value))}`);
        break;
      case "gt":
        clauses.push(`${column} > ${bind(resolveValue(filter.value))}`);
        break;
      case "gte":
        clauses.push(`${column} >= ${bind(resolveValue(filter.value))}`);
        break;
      case "like":
        clauses.push(`${column} LIKE ${bind(resolveValue(filter.value))}`);
        break;
      case "ilike":
        clauses.push(`${column} ILIKE ${bind(resolveValue(filter.value))}`);
        break;
      case "contains":
      case "starts_with":
      case "ends_with": {
        const text = scalarText(resolveValue(filter.value), index, filter.op);
        clauses.push(`${column}::text ILIKE ${bind(likePattern(filter.op, text))}`);
        break;
      }
      case "in": {
        const items = (filter.value as unknown[]).map((entry) => bind(resolveValue(entry)));
        clauses.push(`${column} IN (${items.join(", ")})`);
        break;
      }
      case "is_null":
        clauses.push(`${column} IS NULL`);
        break;
      case "is_not_null":
        clauses.push(`${column} IS NOT NULL`);
        break;
    }
  });

  return { clauses, values };
}
