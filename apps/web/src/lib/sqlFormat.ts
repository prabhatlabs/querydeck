// SQL formatting for the editor toolbar (PostgreSQL dialect).
import { format } from "sql-formatter";

export function formatSql(sql: string): string {
  return format(sql, { language: "postgresql", keywordCase: "upper" });
}
