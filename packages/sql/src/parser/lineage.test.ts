import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "@querydeck/core";
import { DEFAULT_FIELDS } from "@querydeck/types";
import { classifySql } from "./engine.js";
import { applySqlRowFilters, resolveSqlLineage } from "./lineage.js";
import { maskSqlRows } from "../query/mask.js";

function fields(patch: Partial<typeof DEFAULT_FIELDS> = {}) {
  return { ...structuredClone(DEFAULT_FIELDS), ...patch };
}

function maskJsonRows(sql: string, rows: Record<string, unknown>[], fieldPatch: Partial<typeof DEFAULT_FIELDS> = {}, pii = {}) {
  const c = classifySql(sql);
  return maskSqlRows(rows, fields(fieldPatch), "query", resolveSqlLineage(c.ast), pii);
}

describe("SQL output lineage", () => {
  test("maps aliases, expressions, subqueries, CTEs and joins to source columns", () => {
    const alias = resolveSqlLineage(classifySql("SELECT email AS id, upper(name) AS up FROM public.users").ast);
    expect(alias.columns.get("id")).toEqual([{ schema: "public", table: "users", column: "email" }]);
    expect(alias.columns.get("up")).toEqual([{ schema: "public", table: "users", column: "name" }]);

    const sub = resolveSqlLineage(classifySql("SELECT x FROM (SELECT email AS x FROM public.users) sub").ast);
    expect(sub.columns.get("x")).toEqual([{ schema: "public", table: "users", column: "email" }]);

    const cte = resolveSqlLineage(
      classifySql("WITH c AS (SELECT email AS e FROM public.users) SELECT e FROM c").ast,
    );
    expect(cte.columns.get("e")).toEqual([{ schema: "public", table: "users", column: "email" }]);

    const joined = resolveSqlLineage(
      classifySql(
        "SELECT a.email, b.ssn FROM public.users a LEFT JOIN public.secrets b ON b.id = a.id",
      ).ast,
    );
    expect(joined.columns.get("email")).toEqual([{ schema: "public", table: "users", column: "email" }]);
    expect(joined.columns.get("ssn")).toEqual([{ schema: "public", table: "secrets", column: "ssn" }]);

    const recursive = resolveSqlLineage(
      classifySql(
        "WITH RECURSIVE c(id, password) AS (SELECT id, password FROM public.users WHERE id = 1 UNION ALL SELECT u.id, u.password FROM public.users u WHERE u.id < 3) SELECT password AS x FROM c",
      ).ast,
    );
    expect(recursive.columns.get("x")).toContainEqual({ schema: "public", table: "users", column: "password" });
  });

  test("wildcards record all possible relations fail-closed", () => {
    const all = resolveSqlLineage(classifySql("SELECT * FROM public.users JOIN public.secrets ON true").ast);
    expect(all.wildcardRelations.map((r) => r.table).sort()).toEqual(["secrets", "users"]);
    const one = resolveSqlLineage(
      classifySql("SELECT u.* FROM public.users u JOIN public.secrets s ON s.user_id = u.id").ast,
    );
    expect(one.wildcardRelations.map((r) => r.table)).toEqual(["users"]);
  });

  test("UNION combines positional source columns", () => {
    const l = resolveSqlLineage(
      classifySql("SELECT email FROM public.users UNION SELECT password FROM public.secrets").ast,
    );
    expect(l.columns.get("email")).toEqual([
      { schema: "public", table: "users", column: "email" },
      { schema: "public", table: "secrets", column: "password" },
    ]);
  });

  test("masking follows source fields through aliases/subqueries/CTEs/joins and expressions", () => {
    const out1 = maskJsonRows(
      "SELECT email AS id FROM public.users",
      [{ id: "alice@example.com" }],
      { allow: { users: ["id"] } },
      { users: ["email"] },
    );
    expect(out1[0]!.id).toBe("[REDACTED]");

    const out2 = maskJsonRows(
      "SELECT password AS harmless FROM public.users",
      [{ harmless: "hunter2" }],
    );
    expect(out2[0]!.harmless).toBe("[REDACTED]");

    const out3 = maskJsonRows(
      "SELECT y FROM (SELECT ssn_field AS y FROM public.secrets) s",
      [{ y: "123-45-6789" }],
      {},
      { secrets: ["ssn_field"] },
    );
    expect(out3[0]!.y).toBe("[REDACTED]");

    const out4 = maskJsonRows(
      "WITH c AS (SELECT email AS e FROM public.users) SELECT e FROM c",
      [{ e: "alice@example.com" }],
      { allow: { users: ["id"] } },
    );
    expect(out4[0]!.e).toBe("[REDACTED]");

    const out5 = maskJsonRows(
      "SELECT upper(password) AS up FROM public.users",
      [{ up: "HUNTER2" }],
    );
    expect(out5[0]!.up).toBe("[REDACTED]");

    const out6 = maskJsonRows(
      "SELECT email FROM public.users UNION SELECT password FROM public.secrets",
      [{ email: "x" }],
    );
    expect(out6[0]!.email).toBe("[REDACTED]");
  });

  test("wildcard join masking fails closed when any joined relation protects the output key", () => {
    const out = maskJsonRows(
      "SELECT * FROM public.users u JOIN public.secrets s ON s.user_id = u.id",
      [{ email: "alice@example.com", ssn: "123" }],
      { allow: { secrets: ["id"] } },
    );
    expect(out[0]!.email).toBe("[REDACTED]");
    expect(out[0]!.ssn).toBe("[REDACTED]");
  });
});

describe("SQL relation-bound row filters", () => {
  test("SELECT 1/constant queries are untouched", () => {
    const sql = "SELECT 1 AS x";
    const c = classifySql(sql);
    expect(applySqlRowFilters(c, ["tenant_id = 1"], sql)).toBe(sql);
  });

  test("filters bind inside the source relation before output aliases", () => {
    const sql = "SELECT note AS real_note, 'keep' AS note FROM public.users WHERE id = $1";
    const out = applySqlRowFilters(classifySql(sql), ["note = 'hidden'"], sql);
    // The predicate must apply against public.users source columns, not the outer
    // alias `note` (which is a constant projection alias).
    expect(out).toContain("FROM (SELECT *");
    expect(out).toContain("public.users");
    expect(out).toContain("note = ('hidden')");
    expect(out.indexOf("public.users")).toBeLessThan(out.indexOf("note = ('hidden')"));
  });

  test("ANDs multiple predicates and wraps joins per relation", () => {
    const sql = "SELECT u.id FROM public.users u JOIN public.orders o ON o.user_id = u.id";
    const out = applySqlRowFilters(classifySql(sql), ["tenant_id = 1", "deleted_at IS NULL"], sql);
    expect(out).toContain("tenant_id = (1)");
    expect(out).toContain("deleted_at IS NULL");
    expect(out).toContain("AS u");
    expect(out).toContain("AS o");
  });

  test("malformed policy filters fail closed", () => {
    const sql = "SELECT * FROM public.users";
    let code: string | null = null;
    try {
      applySqlRowFilters(classifySql(sql), ["not valid sql ("], sql);
    } catch (err) {
      code = err instanceof QueryDeckError ? err.code : "OTHER";
    }
    expect(code).toBe("ROW_FILTER_INVALID");
  });
});

describe("scalar subquery projection masking", () => {
  test("traces scalar subquery output to its source column despite an innocuous alias", () => {
    const out = maskJsonRows(
      "SELECT (SELECT password FROM public.users LIMIT 1) AS x",
      [{ x: "hunter2" }],
    );
    expect(out[0]!.x).toBe("[REDACTED]");
  });

  test("masks scalar subqueries with configured mode (hash/partial)", () => {
    const hashed = maskJsonRows(
      "SELECT (SELECT password FROM public.users LIMIT 1) AS x",
      [{ x: "hunter2" }],
      { mode: "hash" },
    );
    expect(hashed[0]!.x).toStartWith("sha256:");
  });

  test("non-protected scalar subquery sources are not over-masked", () => {
    const out = maskJsonRows(
      "SELECT (SELECT id FROM public.users LIMIT 1) AS x",
      [{ x: 42 }],
    );
    expect(out[0]!.x).toBe(42);
  });
});
