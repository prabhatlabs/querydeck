// Schema-aware SQL completion helpers (pure, shared with tests).
import type { SqlCompletionResponse } from "@querydeck/types";

export type SqlCompletionKind = "schema" | "table" | "column";

export interface SqlCompletion {
  label: string;
  kind: SqlCompletionKind;
  detail?: string;
}

/** Returns the identifier before a trailing dot (`users.` -> "users"), if any. */
export function trailingQualifier(textBefore: string): string | null {
  const match = /([A-Za-z_][A-Za-z0-9_]*)\.\s*$/.exec(textBefore);
  return match ? match[1]! : null;
}

export function sqlCompletions(meta: SqlCompletionResponse, qualifier: string | null): SqlCompletion[] {
  const tablesBySchema = new Map<string, Set<string>>();
  const columnsByTable = new Map<string, Map<string, string>>();
  for (const row of meta) {
    if (!tablesBySchema.has(row.schema)) tablesBySchema.set(row.schema, new Set());
    tablesBySchema.get(row.schema)!.add(row.table);
    if (!columnsByTable.has(row.table)) columnsByTable.set(row.table, new Map());
    const cols = columnsByTable.get(row.table)!;
    if (!cols.has(row.column)) cols.set(row.column, row.dataType);
  }

  if (!qualifier) {
    const schemas: SqlCompletion[] = [...tablesBySchema.keys()].map((schema) => ({ label: schema, kind: "schema" }));
    const tables: SqlCompletion[] = [...columnsByTable.keys()].map((table) => ({ label: table, kind: "table" }));
    return [...schemas, ...tables];
  }

  const columns = columnsByTable.get(qualifier);
  if (columns) {
    return [...columns.entries()].map(([column, dataType]) => ({
      label: column,
      kind: "column" as const,
      detail: dataType,
    }));
  }
  const tables = tablesBySchema.get(qualifier);
  if (tables) return [...tables].map((table) => ({ label: table, kind: "table" as const }));
  return [];
}
