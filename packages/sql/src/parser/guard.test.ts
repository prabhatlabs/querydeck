import { describe, expect, test } from "bun:test";
import { DEFAULT_SQL_POLICY } from "@querydeck/types";
import { QueryDeckError } from "@querydeck/core";
import { classifySql } from "./engine.js";
import { enforceSqlPolicy, injectLimit, injectRowFilters, isDdlAllowed } from "./guard.js";

function policy(patch: (p: ReturnType<typeof structuredClone<typeof DEFAULT_SQL_POLICY>>) => void = () => {}) {
  const p = structuredClone(DEFAULT_SQL_POLICY);
  patch(p);
  return p;
}

function codeOf(fn: () => void): string | undefined {
  try {
    fn();
    return undefined;
  } catch (err) {
    return err instanceof QueryDeckError ? err.code : "NON_QUERYDECK";
  }
}

describe("SQL statement policy", () => {
  test("multi-statement queries are denied", () => {
    const sql = "SELECT 1; DELETE FROM users";
    const p = policy();
    expect(codeOf(() => enforceSqlPolicy(p, classifySql(sql), sql))).toBe("MULTI_STATEMENT_BLOCKED");
  });

  test("cross joins are denied by default", () => {
    const sql = "SELECT * FROM a CROSS JOIN b";
    const p = policy();
    expect(codeOf(() => enforceSqlPolicy(p, classifySql(sql), sql))).toBe("JOIN_TYPE_DENIED");
  });

  test("FOR UPDATE is denied by default", () => {
    const sql = "SELECT * FROM a FOR UPDATE";
    const p = policy();
    expect(codeOf(() => enforceSqlPolicy(p, classifySql(sql), sql))).toBe("LOCK_CLAUSE_DENIED");
  });

  test("SELECT * is denied when the field policy forbids it", () => {
    const sql = "SELECT * FROM a";
    const p = policy((x) => {
      x.controls.fields.forbidSelectStar = true;
    });
    expect(codeOf(() => enforceSqlPolicy(p, classifySql(sql), sql))).toBe("SELECT_STAR_DENIED");
  });

  test("DDL must match the allowlist", () => {
    const sql = "CREATE TABLE t (id int)";
    const c = classifySql(sql);
    const deny = policy();
    expect(codeOf(() => enforceSqlPolicy(deny, c, sql))).toBe("DDL_DENIED");
    const allow = policy((x) => {
      x.sql.ddlAllow = ["CREATE TABLE"];
    });
    expect(codeOf(() => enforceSqlPolicy(allow, c, sql))).toBeUndefined();
    expect(isDdlAllowed(allow, sql)).toBe(true);
  });
});

describe("SQL result shaping helpers", () => {
  test("injectLimit wraps a statement and strips a trailing semicolon", () => {
    expect(injectLimit("SELECT * FROM t;", 5)).toBe("SELECT * FROM (SELECT * FROM t) AS _qd_capped LIMIT 5");
  });

  test("injectRowFilters ANDs policy predicates", () => {
    const sql = injectRowFilters("SELECT * FROM t", ["tenant_id = 1", "deleted_at IS NULL"], 10);
    expect(sql).toContain("(tenant_id = 1) AND (deleted_at IS NULL)");
    expect(sql).toContain("LIMIT 10");
  });
});
