export type ExportFormat = "csv" | "json";

export type SqlWriteOp = "insert" | "update" | "delete";
export interface SchemaRow { schema_name: string }
export interface TableRow { table_schema: string; table_name: string; table_type: string }

/** Query options for the paginated table data viewer. */
export interface PageQuery {
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDir?: import("./ui.js").SortDir;
  filterCol?: string;
  filterVal?: string;
}

export interface ColumnRow {
  column_name: string;
  data_type: string;
  is_nullable: string;
  column_default: string | null;
  ordinal_position: number;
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
}

export interface ExplainResult {
  warning: string;
  analyze_executes: boolean;
  rows: unknown[];
}
