// Engine-agnostic filter-row lifecycle. SQL columns and Mongo dotted fields
// are both just strings here; each engine supplies its own operator catalog
// and compilation step (parameterised SQL vs Mongo query documents).

export function needsFilterValue(operator: string, noValueOps: readonly string[]): boolean {
  return !noValueOps.includes(operator);
}

export function isCompleteFilter(
  field: string,
  operator: string,
  value: string,
  noValueOps: readonly string[],
): boolean {
  if (!field.trim()) return false;
  if (!needsFilterValue(operator, noValueOps)) return true;
  return value !== "";
}

export function activeFilters<R>(
  rows: R[],
  fieldOf: (row: R) => string,
  valueOf: (row: R) => string,
  noValueOps: readonly string[],
): R[] {
  return rows.filter((row) =>
    isCompleteFilter(fieldOf(row), (row as { operator: string }).operator, valueOf(row), noValueOps),
  );
}

export function hasFilterDraft<R>(rows: R[], fieldOf: (row: R) => string, valueOf: (row: R) => string): boolean {
  return rows.some((row) => fieldOf(row) !== "" || valueOf(row) !== "");
}

export function sameFilters<R>(a: R[], b: R[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
