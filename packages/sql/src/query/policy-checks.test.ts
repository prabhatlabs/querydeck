import { describe, expect, test } from "bun:test";
import { classifySql } from "../parser/engine.js";
import { applySqlRowFilters } from "../parser/lineage.js";
import { buildAgePredicate } from "./age.js";
import { isSqlFullScan, isSqlIntrospection, sqlCrossesSchemas } from "./policy-checks.js";

describe("SQL policy predicates", () => {
  test("fullScan is an unbounded table read without WHERE or LIMIT", () => {
    expect(isSqlFullScan(classifySql("SELECT * FROM public.users"))).toBe(true);
    expect(isSqlFullScan(classifySql("SELECT count(*) FROM public.users"))).toBe(true);
    expect(isSqlFullScan(classifySql("SELECT * FROM public.users WHERE id = 1"))).toBe(false);
    expect(isSqlFullScan(classifySql("SELECT * FROM public.users LIMIT 5"))).toBe(false);
    expect(isSqlFullScan(classifySql("SELECT 1 AS x"))).toBe(false);
    expect(isSqlFullScan(classifySql("EXPLAIN SELECT * FROM public.users"))).toBe(false);
    // Constant predicates and OFFSET-only clauses are not real bounds.
    expect(isSqlFullScan(classifySql("SELECT * FROM public.users WHERE true"))).toBe(true);
    expect(isSqlFullScan(classifySql("SELECT * FROM public.users WHERE 1=1"))).toBe(true);
    expect(isSqlFullScan(classifySql("SELECT * FROM public.users OFFSET 0"))).toBe(true);
    expect(isSqlFullScan(classifySql("SELECT * FROM public.users LIMIT 5 OFFSET 0"))).toBe(false);
  });

  test("an outer LIMIT bounds CTE reads", () => {
    expect(
      isSqlFullScan(classifySql("WITH c AS (SELECT id AS x FROM public.users) SELECT x FROM c LIMIT 1")),
    ).toBe(false);
  });

  test("fullScan respects bounds inside subqueries, CTEs, UNION branches and recursive CTEs", () => {
    expect(isSqlFullScan(classifySql("SELECT x FROM (SELECT id AS x FROM public.users WHERE id = 1) s"))).toBe(false);
    expect(
      isSqlFullScan(classifySql("WITH c AS (SELECT id AS x FROM public.users WHERE id = 1) SELECT x FROM c")),
    ).toBe(false);
    expect(isSqlFullScan(classifySql("SELECT x FROM (SELECT id AS x FROM public.users) s"))).toBe(true);
    expect(isSqlFullScan(classifySql("WITH c AS (SELECT id AS x FROM public.users) SELECT x FROM c"))).toBe(true);
    expect(
      isSqlFullScan(
        classifySql("SELECT id FROM public.users WHERE id = 1 UNION SELECT id FROM public.users WHERE id = 2"),
      ),
    ).toBe(false);
    expect(
      isSqlFullScan(
        classifySql(
          "WITH RECURSIVE c(n) AS (SELECT 1 AS n UNION ALL SELECT n + 1 FROM c WHERE n < 3) SELECT n FROM c",
        ),
      ),
    ).toBe(false);
  });

  test("maxAgeDays predicate is parseable by the row-filter SQL normalizer", () => {
    const sql = "SELECT id FROM public.users WHERE id = 1";
    const predicate = buildAgePredicate("created_at", 30);
    expect(predicate).toContain("interval '30 days'");
    const filtered = applySqlRowFilters(classifySql(sql), [predicate], sql);
    expect(filtered).toContain("created_at");
    expect(filtered).toContain("30 days");
  });

  test("introspection detects SHOW, identity keywords and server functions", () => {
    for (const sql of [
      "SHOW search_path",
      "SELECT current_setting('data_directory')",
      "SELECT current_user",
      "SELECT session_user",
      "SELECT version()",
      "SELECT current_database()",
      "SELECT pg_read_file('/etc/passwd')",
    ]) {
      expect(isSqlIntrospection(classifySql(sql))).toBe(true);
    }
    expect(isSqlIntrospection(classifySql("SELECT id, email FROM public.users WHERE id = 1"))).toBe(false);
    expect(isSqlIntrospection(classifySql("SELECT now()"))).toBe(false);
  });

  test("cross-schema joins are detected only across distinct defined schemas", () => {
    expect(
      sqlCrossesSchemas(classifySql("SELECT * FROM public.users u JOIN analytics.events e ON e.user_id = u.id")),
    ).toBe(true);
    expect(
      sqlCrossesSchemas(classifySql("SELECT * FROM public.users u JOIN public.orders o ON o.user_id = u.id")),
    ).toBe(false);
    expect(
      sqlCrossesSchemas(classifySql("SELECT * FROM users u JOIN public.orders o ON o.user_id = u.id")),
    ).toBe(false);
  });
});
