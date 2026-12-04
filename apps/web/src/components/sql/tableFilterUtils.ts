import type { FilterOperator, TableFilter } from "@querydeck/types";
import {
  activeFilters as sharedActiveFilters,
  hasFilterDraft as sharedHasFilterDraft,
  isCompleteFilter as sharedIsCompleteFilter,
  needsFilterValue,
  sameFilters as sharedSameFilters,
} from "@querydeck/ui";

// SQL-specific operator catalog; the row lifecycle itself is shared with Mongo.
export const FILTER_OPERATORS: { value: FilterOperator; label: string }[] = [
  { value: "contains", label: "contains" },
  { value: "equals", label: "equals" },
  { value: "not_equals", label: "not equals" },
  { value: "starts_with", label: "starts with" },
  { value: "ends_with", label: "ends with" },
  { value: "is_null", label: "is null" },
  { value: "is_not_null", label: "is not null" },
];

const NO_VALUE_OPS: readonly string[] = ["is_null", "is_not_null"];
const fieldOf = (filter: TableFilter) => filter.column;
const valueOf = (filter: TableFilter) => filter.value ?? "";

export function filterNeedsValue(operator: FilterOperator): boolean {
  return needsFilterValue(operator, NO_VALUE_OPS);
}

export function isCompleteFilter(filter: TableFilter): boolean {
  return sharedIsCompleteFilter(fieldOf(filter), filter.operator, valueOf(filter), NO_VALUE_OPS);
}

export function activeFilters(filters: TableFilter[]): TableFilter[] {
  return sharedActiveFilters(filters, fieldOf, valueOf, NO_VALUE_OPS);
}

export function hasFilterDraft(filters: TableFilter[]): boolean {
  return sharedHasFilterDraft(filters, fieldOf, valueOf);
}

export function createEmptyFilter(): TableFilter {
  return { column: "", operator: "contains", value: "" };
}

export function sameFilters(a: TableFilter[], b: TableFilter[]): boolean {
  return sharedSameFilters(a, b);
}
