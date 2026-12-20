// Shared form helpers for the SQL and MongoDB bulk import dialogs.
import type {
  ConflictMode,
  DescribeTable,
  MongoImportFormat,
  MongoImportInput,
  SqlImportFormat,
  SqlImportInput,
} from "@querydeck/types";

export interface ImportConflictOption {
  value: ConflictMode;
  label: string;
  description: string;
}

export const IMPORT_CONFLICT_OPTIONS: readonly ImportConflictOption[] = [
  {
    value: "error",
    label: "Error and roll back",
    description: "Reject and roll back the whole import if a matching key already exists.",
  },
  {
    value: "skip",
    label: "Skip conflicts",
    description: "Insert new records and ignore ones whose key already exists.",
  },
  {
    value: "upsert",
    label: "Upsert",
    description: "Insert new records and update existing ones with a matching key.",
  },
];

export interface ImportFormatOption<T extends string> {
  value: T;
  label: string;
}

export const SQL_IMPORT_FORMAT_OPTIONS: readonly ImportFormatOption<SqlImportFormat>[] = [
  { value: "csv", label: "CSV" },
  { value: "json", label: "JSON array" },
];

export const MONGO_IMPORT_FORMAT_OPTIONS: readonly ImportFormatOption<MongoImportFormat>[] = [
  { value: "csv", label: "CSV" },
  { value: "json", label: "JSON array" },
  { value: "ndjson", label: "NDJSON (one document per line)" },
];

export function conflictOption(mode: ConflictMode): ImportConflictOption {
  return IMPORT_CONFLICT_OPTIONS.find((option) => option.value === mode) ?? IMPORT_CONFLICT_OPTIONS[0]!;
}

/** Parse a comma-separated column list, trimming spaces and dropping empty items. */
export function splitImportColumns(input: string): string[] | undefined {
  const columns = input
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return columns.length > 0 ? columns : undefined;
}

export interface SqlImportFormValues {
  workspaceId: string;
  schema: string;
  table: string;
  format: SqlImportFormat;
  conflict: ConflictMode;
  conflictColumns: string;
  columns: string;
  header: boolean;
  emptyAsNull: boolean;
  data: string;
}

export function buildSqlImportInput(form: SqlImportFormValues): SqlImportInput {
  const csv = form.format === "csv";
  const columns = csv && form.header ? undefined : splitImportColumns(form.columns);
  return {
    workspace: form.workspaceId,
    schema: form.schema,
    table: form.table,
    format: form.format,
    conflict: form.conflict,
    conflictColumns: form.conflict === "upsert" ? splitImportColumns(form.conflictColumns) : undefined,
    columns,
    header: csv ? form.header : undefined,
    emptyAsNull: csv ? form.emptyAsNull : undefined,
    data: form.data,
  };
}

export function validateSqlImportForm(form: Pick<SqlImportFormValues, "data">): string | null {
  if (!form.data.trim()) return "Paste data or choose a file to import.";
  return null;
}

export interface MongoImportFormValues {
  workspaceId: string;
  db: string;
  collection: string;
  format: MongoImportFormat;
  conflict: ConflictMode;
  columns: string;
  header: boolean;
  emptyAsNull: boolean;
  inferTypes: boolean;
  data: string;
}

export function buildMongoImportInput(form: MongoImportFormValues): MongoImportInput {
  const csv = form.format === "csv";
  return {
    workspace: form.workspaceId,
    db: form.db,
    collection: form.collection,
    format: form.format,
    conflict: form.conflict,
    columns: csv && !form.header ? splitImportColumns(form.columns) : undefined,
    header: csv ? form.header : undefined,
    emptyAsNull: csv ? form.emptyAsNull : undefined,
    inferTypes: csv ? form.inferTypes : undefined,
    data: form.data,
  };
}

export function validateMongoImportForm(
  form: Pick<MongoImportFormValues, "format" | "header" | "columns" | "data">,
): string | null {
  if (!form.data.trim()) return "Paste data or choose a file to import.";
  if (form.format === "csv" && !form.header && !splitImportColumns(form.columns)) {
    return "Headerless CSV requires a comma-separated column list.";
  }
  return null;
}

/** Table columns and primary key from describe output, for import hints. */
export function importTargetSummary(described: Pick<DescribeTable, "columns" | "constraints">): {
  columns: string[];
  primaryKey: string[];
} {
  const primaryKey = described.constraints
    .filter((constraint) => constraint.constraint_type === "PRIMARY KEY" && constraint.column_name)
    .map((constraint) => constraint.column_name as string);
  return {
    columns: described.columns.map((column) => column.column_name),
    primaryKey,
  };
}
