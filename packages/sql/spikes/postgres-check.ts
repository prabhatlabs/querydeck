// Spike 1/5 — PostgreSQL connectivity.
import { createPgClient } from "../src/connection/client.js";

const URL =
  process.env.POSTGRES_URL ?? process.env.DATABASE_URL ?? "postgres://querydeck:querydeck@127.0.0.1:5432/querydeck";
console.log(`Connecting to ${URL.replace(/:[^:@]+@/, ":***@")}`);
try {
  const sql = createPgClient(URL);
  const rows = await sql`SELECT 1 AS ok, current_user AS user, version() AS version`;
  console.log("PASS  postgres connected");
  console.log(`  user=${rows[0].user} ok=${rows[0].ok}`);
  console.log(`  version=${String(rows[0].version).slice(0, 60)}`);
  await sql.end();
} catch (e: any) {
  console.log(
    "FAIL  postgres not reachable — docker run -d --name querydeck-pg -e POSTGRES_USER=querydeck -e POSTGRES_PASSWORD=querydeck -e POSTGRES_DB=querydeck -p 5432:5432 postgres:16",
  );
  console.log(`  error: ${e.code ?? e.message}`);
  process.exit(1);
}
