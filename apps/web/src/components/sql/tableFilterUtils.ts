import type { FilterOperator, TableFilter } from "@querydeck/types";

export const FILTER_OPERATORS: { value: FilterOperator; label: string }[] = [
  { value: "contains", label: "contains" },
  { value: "equals", label: "equals" },
  { value: "not_equals", label: "not equals" },
  { value: "starts_with", label: "starts with" },
  { value: "ends_with", label: "ends with" },
  { value: "is_null", label: "is null" },
  { value: "is_not_null", label: "is not null" },
];

export function filterNeedsValue(operator: FilterOperator): boolean {
  return operator !== "is_null" && operator !== "is_not_null";
}

export function isCompleteFilter(filter: TableFilter): boolean {
  if (!filter.column) return false;
  if (!filterNeedsValue(filter.operator)) return true;
  return filter.value !== undefined && filter.value !== "";
}

export function activeFilters(filters: TableFilter[]): TableFilter[] {
  return filters.filter(isCompleteFilter);
}

export function hasFilterDraft(filters: TableFilter[]): boolean {
  return filters.some((filter) => filter.column !== "" || (filter.value ?? "") !== "");
}

export function createEmptyFilter(): TableFilter {
  return { column: "", operator: "contains", value: "" };
}

export function sameFilters(a: TableFilter[], b: TableFilter[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
