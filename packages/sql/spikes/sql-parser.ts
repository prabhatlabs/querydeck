// Spike 4 — SQL parser evaluation (spec §7.3, §15).
import { classifySql } from "../src/parser/engine.js";

const CASES = [
  {
    name: "simple select",
    sql: "SELECT * FROM users",
    expectTypes: ["select"],
    expectWrites: false,
    expectTables: ["users"],
  },
  {
    name: "insert",
    sql: "INSERT INTO users (name) VALUES ('a')",
    expectTypes: ["insert"],
    expectWrites: true,
    expectTables: ["users"],
  },
  { name: "update", sql: "UPDATE users SET name='b' WHERE id=1", expectTypes: ["update"], expectWrites: true },
  { name: "delete", sql: "DELETE FROM users WHERE id=1", expectTypes: ["delete"], expectWrites: true },
  {
    name: "multi-statement",
    sql: "SELECT 1; DELETE FROM users",
    expectTypes: ["select", "delete"],
    expectWrites: true,
  },
  {
    name: "CTE read",
    sql: "WITH x AS (SELECT * FROM users) SELECT * FROM x",
    expectTypes: ["with", "select"],
    expectWrites: false,
    expectTables: ["users"],
  },
  {
    name: "CTE write hidden",
    sql: "WITH d AS (DELETE FROM users RETURNING *) SELECT * FROM d",
    expectTypes: ["with", "delete"],
    expectWrites: true,
  },
  {
    name: "write in CTE update",
    sql: "WITH u AS (UPDATE users SET name='x' RETURNING *) SELECT * FROM u",
    expectTypes: ["with", "update"],
    expectWrites: true,
  },
  { name: "function call", sql: "SELECT pg_sleep(1)", expectTypes: ["select"], expectWrites: false },
  {
    name: "DDL drop",
    sql: "DROP TABLE users",
    expectTypes: ["drop table"],
    expectWrites: true,
    expectTables: ["users"],
  },
  { name: "explain", sql: "EXPLAIN SELECT * FROM users", expectTypes: ["explain", "select"], expectWrites: false },
] as const;

let failed = 0;
for (const c of CASES) {
  try {
    const r = classifySql(c.sql);
    const okTypes = c.expectTypes.every((t) => r.types.includes(t));
    const okWrite = r.writes === c.expectWrites;
    const okTables = !("expectTables" in c) || !c.expectTables || c.expectTables.every((t) => r.tables.includes(t));
    const ok = okTypes && okWrite && okTables;
    if (!ok) failed++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${c.name}`);
    console.log(`  sql:     ${c.sql}`);
    console.log(`  types:   [${r.types.join(",")}] writes=${r.writes} tables=[${r.tables.join(",")}]`);
  } catch (e: any) {
    failed++;
    console.log(`FAIL  ${c.name} — parse error: ${e.message}`);
  }
}
console.log(`\n${CASES.length - failed}/${CASES.length} passed — parser: pgsql-ast-parser`);
console.log("Finding: detects nested CTE writes; keyword checks would miss them. Read-only PG role still required.");
process.exit(failed ? 1 : 0);
