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

export interface DropColumnInput {
  schema: string;
  table: string;
  column: string;
}

export interface CreateIndexInput {
  schema: string;
  table: string;
  name: string;
  columns: string[];
  unique?: boolean;
}

export interface DropIndexInput {
  schema: string;
  name: string;
}

export interface TruncateTableInput {
  schema: string;
  table: string;
  restartIdentity?: boolean;
}

export interface RenameTableInput {
  schema: string;
  table: string;
  newName: string;
}

export interface CreateSchemaInput {
  schema: string;
}

export interface DropSchemaInput {
  schema: string;
}

export interface CreateViewInput {
  schema: string;
  name: string;
  sql: string;
}

export interface AddForeignKeyInput {
  schema: string;
  table: string;
  name: string;
  column: string;
  refSchema: string;
  refTable: string;
  refColumn: string;
}

export interface DropConstraintInput {
  schema: string;
  table: string;
  name: string;
}

/** Flat column metadata for editor completion (human UI only). */
export interface SqlCompletionColumn {
  schema: string;
  table: string;
  column: string;
  dataType: string;
}
export type SqlCompletionResponse = SqlCompletionColumn[];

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

export interface SqlForeignKeyRef {
  constraint_name: string;
  column_name: string;
  referenced_schema: string;
  referenced_table: string;
  referenced_column: string;
}

export interface DescribeTable {
  columns: ColumnRow[];
  indexes: Array<{ index_name: string; column_name: string; indisunique: boolean; indisprimary: boolean }>;
  constraints: Array<{ constraint_name: string; constraint_type: string; column_name: string | null }>;
  /** Column-level foreign-key targets (one row per column of composite FKs). */
  foreignKeys: SqlForeignKeyRef[];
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

/** Best-effort pre-run summary from POST /api/sql/classify (parse only, no DB access). */
export interface SqlClassifyResponse {
  types: string[];
  writes: boolean;
  tables: string[];
  isExplain: boolean;
  explainAnalyze: boolean;
  statementCount: number;
}

/** Input for POST /api/sql/resume — fetch the next page of a spooled (truncated) result. */
export interface SqlResumeInput {
  workspace: string;
  queryId: string;
  offset?: number;
  limit?: number;
}

/** One page read from the server-side spool; the query is NOT re-run. */
export interface SqlResumeResponse {
  rows: unknown[];
  total: number;
  offset: number;
  next_offset: number | null;
}
