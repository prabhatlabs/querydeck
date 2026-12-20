// Foreign-key navigation helpers for the SQL data grid (pure, shared with tests).
// Describe returns one row per column of a (possibly composite) FK, so rows are
// grouped by constraint before building the target table's filters.
import type { SqlForeignKeyRef, TableFilter } from "@querydeck/types";

export interface FkGroup {
  constraintName: string;
  columns: SqlForeignKeyRef[];
}

/** Every FK group that the given column participates in. */
export function fkGroupsForColumn(foreignKeys: SqlForeignKeyRef[] | undefined, column: string): FkGroup[] {
  const groups = new Map<string, SqlForeignKeyRef[]>();
  for (const fk of foreignKeys ?? []) {
    const list = groups.get(fk.constraint_name) ?? [];
    list.push(fk);
    groups.set(fk.constraint_name, list);
  }
  return [...groups.entries()]
    .filter(([, columns]) => columns.some((fk) => fk.column_name === column))
    .map(([constraintName, columns]) => ({ constraintName, columns }));
}

/** Columns of the current page that are FK sources (for link styling). */
export function foreignKeyColumns(foreignKeys: SqlForeignKeyRef[] | undefined): Set<string> {
  return new Set((foreignKeys ?? []).map((fk) => fk.column_name));
}

/**
 * Filters that select the referenced row(s) in the target table, or null when
 * any composite part of the key is NULL (there is nothing to open).
 */
export function fkFiltersForRow(group: FkGroup, row: Record<string, unknown>): TableFilter[] | null {
  const filters: TableFilter[] = [];
  for (const fk of group.columns) {
    const value = row[fk.column_name];
    if (value === null || value === undefined) return null;
    filters.push({
      column: fk.referenced_column,
      operator: "equals",
      value: typeof value === "object" ? JSON.stringify(value) : String(value),
    });
  }
  return filters;
}

/** The referenced table of a group (all columns of one FK share it). */
export function fkTarget(group: FkGroup): { schema: string; table: string } {
  const first = group.columns[0]!;
  return { schema: first.referenced_schema, table: first.referenced_table };
}
