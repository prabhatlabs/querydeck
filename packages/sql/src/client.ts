// PostgreSQL client (spec §7). Driver: `postgres` (porsager).
import postgres from "postgres";

export function createPgClient(url: string) {
  return postgres(url, { connect_timeout: 3, max: 5, idle_timeout: 20 });
}
export type PgClient = ReturnType<typeof createPgClient>;

export async function testPgConnection(url: string): Promise<{ ok: boolean; user?: string; version?: string; error?: string }> {
  const sql = postgres(url, { connect_timeout: 3 });
  try {
    const rows: any = await sql`SELECT 1 AS ok, current_user AS user, version() AS version`;
    await sql.end();
    return { ok: true, user: rows[0].user, version: String(rows[0].version).slice(0, 80) };
  } catch (e: any) {
    await sql.end().catch(() => {});
    return { ok: false, error: e.code ?? e.message };
  }
}
