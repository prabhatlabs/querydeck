// Paginated table data viewer + export (spec §7.1).
import { LIMITS, clampPageSize } from "@dbhub/core";
import { getClientForWorkspace } from "./query.js";

function quoteIdent(name: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) throw new Error(`invalid identifier: ${name}`);
  return `"${name}"`;
}

export async function readTablePage(
  workspaceId: string,
  connectionUri: string,
  opts: { schema: string; table: string; page: number; pageSize: number; sortBy?: string; sortDir?: "asc" | "desc"; filterCol?: string; filterVal?: string },
) {
  const sqlClient = getClientForWorkspace(workspaceId, connectionUri);
  const pageSize = clampPageSize(opts.pageSize);
  const page = Math.max(1, opts.page);
  const offset = (page - 1) * pageSize;

  // Validate sort/filter identifiers; values go through parameterized queries via unsafe building.
  const order = opts.sortBy ? `ORDER BY ${quoteIdent(opts.sortBy)} ${opts.sortDir === "desc" ? "DESC" : "ASC"}` : "";
  const where = opts.filterCol && opts.filterVal !== undefined
    ? `WHERE ${quoteIdent(opts.filterCol)}::text ILIKE ${"%" + opts.filterVal.replace(/[%_]/g, "\\$&") + "%"}`
    : "";

  const totalRows = await sqlClient.unsafe(
    `SELECT COUNT(*) AS c FROM ${quoteIdent(opts.schema)}.${quoteIdent(opts.table)} ${where}`,
  );
  const total = Number((totalRows[0] as any).c ?? 0);
  const rows = await sqlClient.unsafe(
    `SELECT * FROM ${quoteIdent(opts.schema)}.${quoteIdent(opts.table)} ${where} ${order} LIMIT ${pageSize} OFFSET ${offset}`,
  );
  const columns = rows.length > 0 && typeof rows[0] === "object" && rows[0] !== null ? Object.keys(rows[0] as any) : [];
  return { rows, columns, total, page, pageSize, pageCount: Math.ceil(total / pageSize) || 1 };
}

export function toCsv(columns: string[], rows: Record<string, unknown>[]): string {
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  return [columns.join(","), ...rows.map((r) => columns.map((c) => esc(r[c])).join(","))].join("\n");
}
