// Mongo filter builder helpers. The SQL builder compiles to parameterised SQL;
// this one compiles to Mongo query documents (dotted field paths + operators).
// The shared FilterOperator vocabulary is reused, but the emitted query differs.
import type { FilterOperator } from "@querydeck/types";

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

export function createEmptyMongoFilter(): MongoFilterRow {
  return { field: "", operator: "equals", value: "" };
}

export function mongoFilterNeedsValue(operator: FilterOperator): boolean {
  return operator !== "is_null" && operator !== "is_not_null";
}

export function isCompleteMongoFilter(row: MongoFilterRow): boolean {
  if (!row.field.trim()) return false;
  if (!mongoFilterNeedsValue(row.operator)) return true;
  return row.value !== "";
}

export function activeMongoFilters(rows: MongoFilterRow[]): MongoFilterRow[] {
  return rows.filter(isCompleteMongoFilter);
}

export function hasMongoFilterDraft(rows: MongoFilterRow[]): boolean {
  return rows.some((row) => row.field !== "" || row.value !== "");
}

export function sameMongoFilters(a: MongoFilterRow[], b: MongoFilterRow[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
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
