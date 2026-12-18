export type ExportFormat = "csv" | "json";

export type SqlWriteOp = "insert" | "update" | "delete";
export interface SchemaRow {
  schema_name: string;
}
export interface TableRow {
  table_schema: string;
  table_name: string;
  table_type: string;
}

export type FilterOperator =
  "contains" | "equals" | "not_equals" | "starts_with" | "ends_with" | "is_null" | "is_not_null";

/** One row in the table data viewer's filter builder. Rows combine with AND. */
export interface TableFilter {
  column: string;
  operator: FilterOperator;
  value?: string;
}

/** Query options for the paginated table data viewer. */
export interface PageQuery {
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDir?: import("./ui.js").SortDir;
  filters?: TableFilter[];
  /** @deprecated Use `filters` — kept for backward compatibility. */
  filterCol?: string;
  /** @deprecated Use `filters` — kept for backward compatibility. */
  filterVal?: string;
}

export interface ColumnRow {
  column_name: string;
  data_type: string;
  udt_name?: string | null;
  is_nullable: string;
  column_default: string | null;
  ordinal_position: number;
}

export interface AddColumnInput {
  schema: string;
  table: string;
  column: string;
  dataType: string;
  nullable?: boolean;
  defaultValue?: string | null;
}

export interface EditColumnInput {
  schema: string;
  table: string;
  from: string;
  to?: string;
  dataType?: string;
  nullable?: boolean;
  /** Undefined keeps the current default; null drops it; a string sets a new expression. */
  defaultValue?: string | null;
}

export interface CreateTableColumnInput {
  name: string;
  dataType: string;
  nullable?: boolean;
  defaultValue?: string | null;
  primaryKey?: boolean;
}

export interface CreateTableInput {
  schema: string;
  table: string;
  columns: CreateTableColumnInput[];
}

export interface DropTableInput {
  schema: string;
  table: string;
  kind?: "table" | "view";
}

export interface SqlSchemaColumn {
  name: string;
  dataType: string;
  udtName?: string | null;
  isNullable: boolean;
  defaultValue: string | null;
  isPrimaryKey: boolean;
}

export interface SqlSchemaForeignKey {
  column: string;
  referencedSchema: string;
  referencedTable: string;
  referencedColumn: string;
}

export interface SqlSchemaTable {
  schema: string;
  table: string;
  columns: SqlSchemaColumn[];
  foreignKeys: SqlSchemaForeignKey[];
}

export interface SqlSchemaGraph {
  schema: string;
  tables: SqlSchemaTable[];
}

export interface DescribeTable {
  columns: ColumnRow[];
  indexes: Array<{ index_name: string; column_name: string; indisunique: boolean; indisprimary: boolean }>;
  constraints: Array<{ constraint_name: string; constraint_type: string; column_name: string | null }>;
}

export interface PageResult {
  rows: Record<string, unknown>[];
  columns: string[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export interface QueryResult {
  query_id: string;
  duration_ms: number;
  row_count: number;
  columns: string[];
  rows: unknown[];
  types: string[];
  writes: boolean;
  tables: string[];
  summary: string;
  /** True when rows were spooled and can be fetched with resume. */
  truncated?: boolean;
  /** Offset to pass to sql_resume when truncated. */
  next_offset?: number | null;
  /** Fields masked by the field policy. */
  masked?: boolean;
}

export interface ExplainResult {
  warning: string;
  analyze_executes: boolean;
  rows: unknown[];
}
