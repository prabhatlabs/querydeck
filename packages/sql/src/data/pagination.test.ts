import { describe, expect, test } from "bun:test";
import { buildFilterClause, tableQueryClauses } from "./pagination";

describe("buildFilterClause", () => {
  test("empty and undefined filters produce no WHERE", () => {
    expect(buildFilterClause(undefined)).toEqual({ where: "", params: [] });
    expect(buildFilterClause([])).toEqual({ where: "", params: [] });
  });

  test("parameterizes values and combines rows with AND", () => {
    const { where, params } = buildFilterClause([
      { column: "name", operator: "equals", value: "bob" },
      { column: "age", operator: "is_null" },
    ]);
    expect(where).toBe(`WHERE "name"::text = $1 AND "age" IS NULL`);
    expect(params).toEqual(["bob"]);
  });

  test("escapes LIKE wildcards for contains/starts_with/ends_with", () => {
    expect(buildFilterClause([{ column: "t", operator: "contains", value: "50%_x" }])).toEqual({
      where: `WHERE "t"::text ILIKE $1`,
      params: ["%50\\%\\_x%"],
    });
    expect(buildFilterClause([{ column: "t", operator: "starts_with", value: "a" }])).toEqual({
      where: `WHERE "t"::text ILIKE $1`,
      params: ["a%"],
    });
    expect(buildFilterClause([{ column: "t", operator: "ends_with", value: "a" }])).toEqual({
      where: `WHERE "t"::text ILIKE $1`,
      params: ["%a"],
    });
  });

  test("quotes identifiers so a hostile column cannot inject SQL", () => {
    const { where } = buildFilterClause([{ column: 'x"; DROP TABLE t; --', operator: "equals", value: "1" }]);
    expect(where).toContain('"x""; DROP TABLE t; --"::text');
  });
});

describe("tableQueryClauses", () => {
  test("combines filters, agent row filters and sort", () => {
    const { where, order, params } = tableQueryClauses({
      filters: [{ column: "a", operator: "equals", value: "x" }],
      sortBy: "created_at",
      sortDir: "desc",
      extraFilters: ["owner = 'me'"],
    });
    expect(where).toBe(`WHERE "a"::text = $1 AND owner = 'me'`);
    expect(order).toBe(`ORDER BY "created_at" DESC`);
    expect(params).toEqual(["x"]);
  });

  test("legacy filterCol/filterVal still work as a contains filter", () => {
    const { where, params } = tableQueryClauses({ filterCol: "name", filterVal: "ann" });
    expect(where).toBe(`WHERE "name"::text ILIKE $1`);
    expect(params).toEqual(["%ann%"]);
  });

  test("no filters and no sort produce bare clauses", () => {
    expect(tableQueryClauses({})).toEqual({ where: "", order: "", params: [] });
  });
});
