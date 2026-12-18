/** Common PostgreSQL column types offered by the column/table dialogs. */
export const SQL_COLUMN_TYPES = [
  "text",
  "varchar(255)",
  "integer",
  "bigint",
  "boolean",
  "timestamp",
  "date",
  "numeric",
  "jsonb",
  "uuid",
];

const SQL_IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const SQL_DEFAULT_RE = /^(null|true|false|now\(\)|'(?:[^']|'')*'|[0-9.+-]+)$/i;

export function isValidSqlIdentifier(value: string): boolean {
  return SQL_IDENTIFIER_RE.test(value);
}

export function isValidSqlDefault(value: string): boolean {
  return SQL_DEFAULT_RE.test(value);
}
