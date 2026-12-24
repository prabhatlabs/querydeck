import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "@querydeck/core";
import { classifySql, opOf, qualifiedName } from "./engine.js";

describe("classifySql", () => {
  test("simple select is a read", () => {
    const r = classifySql("SELECT * FROM users");
    expect(r.writes).toBe(false);
    expect(r.types).toContain("select");
    expect(r.tables).toContain("users");
  });

  test("insert/update/delete/drop/truncate are writes", () => {
    for (const sql of [
      "INSERT INTO users (name) VALUES ('a')",
      "UPDATE users SET name = 'b' WHERE id = 1",
      "DELETE FROM users WHERE id = 1",
      "DROP TABLE users",
      "TRUNCATE TABLE users",
    ]) {
      expect(classifySql(sql).writes).toBe(true);
    }
  });

  test("multi-statement including a write is a write", () => {
    const r = classifySql("SELECT 1; DELETE FROM users");
    expect(r.writes).toBe(true);
    expect(r.types).toEqual(expect.arrayContaining(["select", "delete"]));
  });

  test("CTE reads are reads and CTE writes are writes", () => {
    const read = classifySql("WITH x AS (SELECT * FROM users) SELECT * FROM x");
    expect(read.writes).toBe(false);
    expect(read.tables).toContain("users");

    const write = classifySql("WITH d AS (DELETE FROM users RETURNING *) SELECT * FROM d");
    expect(write.writes).toBe(true);

    const update = classifySql("WITH u AS (UPDATE users SET name='x' RETURNING *) SELECT * FROM u");
    expect(update.writes).toBe(true);
  });

  test("unqualified system catalogs classify as pg_catalog", () => {
    const r = classifySql("SELECT schemaname, tablename FROM pg_tables WHERE schemaname = 'public'");
    expect(r.scopes).toContainEqual({ schema: "pg_catalog", table: "pg_tables" });

    const j = classifySql(
      "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'",
    );
    expect(j.scopes).toContainEqual({ schema: "pg_catalog", table: "pg_class" });
    expect(j.scopes).toContainEqual({ schema: "pg_catalog", table: "pg_namespace" });

    // Qualified user tables keep their real schema, even with a pg_ name.
    const q = classifySql("SELECT * FROM public.pg_tables");
    expect(q.scopes).toContainEqual({ schema: "public", table: "pg_tables" });
  });

  test("extracts schema-qualified tables", () => {
    const r = classifySql("SELECT * FROM public.users");
    expect(r.scopes).toContainEqual({ schema: "public", table: "users" });
    expect(r.tables).toContain("public.users");
  });

  test("strips EXPLAIN and flags EXPLAIN ANALYZE", () => {
    const plan = classifySql("EXPLAIN SELECT * FROM users");
    expect(plan.isExplain).toBe(true);
    expect(plan.explainAnalyze).toBe(false);
    expect(plan.writes).toBe(false);

    const analyze = classifySql("EXPLAIN ANALYZE SELECT * FROM users");
    expect(analyze.explainAnalyze).toBe(true);

    const write = classifySql("EXPLAIN ANALYZE DELETE FROM users");
    expect(write.writes).toBe(true);
  });

  test("opOf picks the most restrictive operation", () => {
    expect(opOf(["select"])).toBe("read");
    expect(opOf(["insert"])).toBe("insert");
    expect(opOf(["update"])).toBe("update");
    expect(opOf(["delete"])).toBe("delete");
    expect(opOf(["truncate table"])).toBe("ddl");
    expect(opOf(["create", "insert"])).toBe("ddl");
  });

  test("qualifiedName joins schema and table", () => {
    expect(qualifiedName({ table: "users" })).toBe("users");
    expect(qualifiedName({ schema: "public", table: "users" })).toBe("public.users");
  });

  test("read-only UNION / UNION ALL are reads; write branches still fail closed", () => {
    const union = classifySql("SELECT id FROM users WHERE id = 1 UNION SELECT id FROM users WHERE id = 2");
    expect(union.writes).toBe(false);
    expect(union.scopes).toContainEqual({ table: "users" });
    const unionAll = classifySql("SELECT 1 UNION ALL SELECT 2");
    expect(unionAll.writes).toBe(false);
    const writeUnion = classifySql("SELECT id FROM users UNION SELECT id FROM users; DELETE FROM users");
    expect(writeUnion.writes).toBe(true);
  });

  test("WITH RECURSIVE is classified as a read and records recursiveCte", () => {
    const r = classifySql(
      "WITH RECURSIVE c(n) AS (SELECT 1 AS n UNION ALL SELECT n+1 FROM c WHERE n < 3) SELECT n FROM c",
    );
    expect(r.writes).toBe(false);
    expect(r.inspection.recursiveCte).toBe(true);
  });

  test("unparseable SQL throws a blocked PARSE_ERROR (callers reject / fail closed)", () => {
    try {
      classifySql("SELECT FROM WHERE (");
      expect.unreachable("expected parse failure");
    } catch (err) {
      expect(err).toBeInstanceOf(QueryDeckError);
      expect((err as QueryDeckError).code).toBe("PARSE_ERROR");
      expect((err as QueryDeckError).blocked).toBe(true);
    }
  });
});
