// Mongo filter builder helpers. The row lifecycle is shared with SQL; this
// module supplies the Mongo operator catalog and compiles rows to query docs
// (dotted field paths + operators) instead of parameterised SQL.
import type { FilterOperator } from "@querydeck/types";
import {
  activeFilters as sharedActiveFilters,
  hasFilterDraft as sharedHasFilterDraft,
  isCompleteFilter as sharedIsCompleteFilter,
  needsFilterValue,
  sameFilters as sharedSameFilters,
} from "@querydeck/ui";

export interface MongoFilterRow {
  field: string;
  operator: FilterOperator;
  value: string;
}

export const MONGO_FILTER_OPERATORS: { value: FilterOperator; label: string }[] = [
  { value: "equals", label: "equals" },
  { value: "not_equals", label: "not equals" },
  { value: "contains", label: "contains" },
  { value: "starts_with", label: "starts with" },
  { value: "ends_with", label: "ends with" },
  { value: "is_null", label: "is null / missing" },
  { value: "is_not_null", label: "is not null" },
];

const NO_VALUE_OPS: readonly string[] = ["is_null", "is_not_null"];
const fieldOf = (row: MongoFilterRow) => row.field;
const valueOf = (row: MongoFilterRow) => row.value;

export function createEmptyMongoFilter(): MongoFilterRow {
  return { field: "", operator: "equals", value: "" };
}

export function mongoFilterNeedsValue(operator: FilterOperator): boolean {
  return needsFilterValue(operator, NO_VALUE_OPS);
}

export function isCompleteMongoFilter(row: MongoFilterRow): boolean {
  return sharedIsCompleteFilter(fieldOf(row), row.operator, valueOf(row), NO_VALUE_OPS);
}

export function activeMongoFilters(rows: MongoFilterRow[]): MongoFilterRow[] {
  return sharedActiveFilters(rows, fieldOf, valueOf, NO_VALUE_OPS);
}

export function hasMongoFilterDraft(rows: MongoFilterRow[]): boolean {
  return sharedHasFilterDraft(rows, fieldOf, valueOf);
}

export function sameMongoFilters(a: MongoFilterRow[], b: MongoFilterRow[]): boolean {
  return sharedSameFilters(a, b);
}

function parseValue(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    return text;
  }
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function clauseFor(row: MongoFilterRow): unknown {
  switch (row.operator) {
    case "equals":
      return parseValue(row.value);
    case "not_equals":
      return { $ne: parseValue(row.value) };
    case "contains":
      return { $regex: escapeRegex(row.value), $options: "i" };
    case "starts_with":
      return { $regex: `^${escapeRegex(row.value)}`, $options: "i" };
    case "ends_with":
      return { $regex: `${escapeRegex(row.value)}$`, $options: "i" };
    // In Mongo, an equality match on null also matches missing fields.
    case "is_null":
      return null;
    case "is_not_null":
      return { $ne: null };
  }
}

/** Rows combine with AND. Repeated fields go through $and instead of overwriting. */
export function compileMongoFilters(rows: MongoFilterRow[]): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  const extra: Record<string, unknown>[] = [];
  for (const row of activeMongoFilters(rows)) {
    const clause = { [row.field.trim()]: clauseFor(row) };
    if (!(row.field in filter)) Object.assign(filter, clause);
    else extra.push(clause);
  }
  if (extra.length > 0) filter.$and = extra;
  return filter;
}
