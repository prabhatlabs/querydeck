// SQL saved-view filter shape validation. Shared by core shape validation (create/update,
// human and agent) and the SQL filter compiler, so both reject the same bad shapes.
import { QueryDeckError } from "../errors.js";
import { SQL_VIEW_FILTER_OPS, type SqlViewFilter, type SqlViewFilterOp } from "@querydeck/types";

const OPS = new Set<string>(SQL_VIEW_FILTER_OPS);
const NO_VALUE_OPS = new Set<SqlViewFilterOp>(["is_null", "is_not_null"]);

export function isSqlViewFilterOp(op: unknown): op is SqlViewFilterOp {
  return typeof op === "string" && OPS.has(op);
}

/** Validate a `sql-table` view's `filters` array; throws VIEW_INVALID on any bad clause. */
export function assertValidSqlFilters(filters: unknown): asserts filters is SqlViewFilter[] {
  if (!Array.isArray(filters)) {
    throw new QueryDeckError("filters must be an array of { column, op, value } clauses", "VIEW_INVALID", 400);
  }
  filters.forEach((filter, index) => {
    if (!filter || typeof filter !== "object" || Array.isArray(filter)) {
      throw new QueryDeckError(`filters[${index}] must be an object`, "VIEW_INVALID", 400);
    }
    const clause = filter as { column?: unknown; op?: unknown; value?: unknown };
    if (typeof clause.column !== "string" || clause.column.length === 0) {
      throw new QueryDeckError(`filters[${index}].column must be a non-empty string`, "VIEW_INVALID", 400);
    }
    if (!isSqlViewFilterOp(clause.op)) {
      throw new QueryDeckError(
        `filters[${index}].op must be one of: ${SQL_VIEW_FILTER_OPS.join(", ")}`,
        "VIEW_INVALID",
        400,
      );
    }
    if (NO_VALUE_OPS.has(clause.op)) {
      if (clause.value !== undefined) {
        throw new QueryDeckError(`filters[${index}] (${clause.op}) does not take a value`, "VIEW_INVALID", 400);
      }
      return;
    }
    if (clause.value === undefined) {
      throw new QueryDeckError(`filters[${index}] (${clause.op}) requires a value`, "VIEW_INVALID", 400);
    }
    if (clause.op === "in" && (!Array.isArray(clause.value) || clause.value.length === 0)) {
      throw new QueryDeckError(`filters[${index}] (in) requires a non-empty array value`, "VIEW_INVALID", 400);
    }
  });
}

/**
 * Fail loud when a `where` value looks like an operator clause ({ op, value }).
 * Otherwise it would be bound as a JSON object equality and silently match no rows.
 */
export function assertNoOpShapedWhere(where: unknown): void {
  if (!where || typeof where !== "object" || Array.isArray(where)) return;
  for (const [column, value] of Object.entries(where as Record<string, unknown>)) {
    if (value && typeof value === "object" && !Array.isArray(value) && "op" in value) {
      throw new QueryDeckError(
        `where.${column} looks like an operator clause — put operator filters in "filters" as { column, op, value }`,
        "VIEW_INVALID",
        400,
      );
    }
  }
}
