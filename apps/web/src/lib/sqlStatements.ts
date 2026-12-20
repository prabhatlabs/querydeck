// Statement boundaries for the SQL editor. The scanner is shared with the backend
// (transaction runner), so it lives in @querydeck/core; this module keeps the
// editor's import path stable.
export {
  splitSqlStatements,
  statementAtCursor,
  type SqlStatementSlice,
} from "@querydeck/core/sql-statements";
