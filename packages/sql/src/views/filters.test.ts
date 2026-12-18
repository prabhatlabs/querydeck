import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "@querydeck/core";
import type { SqlViewFilter } from "@querydeck/types";
import { compileSqlFilters } from "./filters.js";

const identity = (raw: unknown) => raw;

function codeOf(fn: () => void): string | null {
  try {
    fn();
    return null;
  } catch (err) {
    return err instanceof QueryDeckError ? err.code : String(err);
  }
}

describe("compileSqlFilters", () => {
  test("compiles comparison operators to parameterized clauses", () => {
    const filters: SqlViewFilter[] = [
      { column: "id", op: "eq", value: 7 },
      { column: "status", op: "ne", value: "archived" },
      { column: "age", op: "lt", value: 30 },
      { column: "age", op: "lte", value: 40 },
      { column: "age", op: "gt", value: 18 },
      { column: "age", op: "gte", value: 21 },
    ];
    const { clauses, values } = compileSqlFilters(filters, identity);
    expect(clauses).toEqual(['"id" = $1', '"status" <> $2', '"age" < $3', '"age" <= $4', '"age" > $5', '"age" >= $6']);
    expect(values).toEqual([7, "archived", 30, 40, 18, 21]);
  });

  test("binds like/ilike patterns raw and wraps text contains/starts_with/ends_with", () => {
    const filters: SqlViewFilter[] = [
      { column: "name", op: "like", value: "A%" },
      { column: "name", op: "ilike", value: "%b%" },
      { column: "name", op: "contains", value: "50%_off" },
      { column: "name", op: "starts_with", value: "Prab" },
      { column: "name", op: "ends_with", value: "shra" },
    ];
    const { clauses, values } = compileSqlFilters(filters, identity);
    expect(clauses).toEqual([
      '"name" LIKE $1',
      '"name" ILIKE $2',
      '"name"::text ILIKE $3',
      '"name"::text ILIKE $4',
      '"name"::text ILIKE $5',
    ]);
    expect(values).toEqual(["A%", "%b%", "%50\\%\\_off%", "Prab%", "%shra"]);
  });

  test("compiles in with one bound parameter per element", () => {
    const { clauses, values } = compileSqlFilters([{ column: "id", op: "in", value: [1, 2, 3] }], identity);
    expect(clauses).toEqual(['"id" IN ($1, $2, $3)']);
    expect(values).toEqual([1, 2, 3]);
  });

  test("compiles is_null / is_not_null without a value", () => {
    const { clauses, values } = compileSqlFilters(
      [
        { column: "email", op: "is_null" },
        { column: "name", op: "is_not_null" },
      ],
      identity,
    );
    expect(clauses).toEqual(['"email" IS NULL', '"name" IS NOT NULL']);
    expect(values).toEqual([]);
  });

  test("continues parameter numbering from startIndex", () => {
    const { clauses, values } = compileSqlFilters([{ column: "name", op: "eq", value: "a" }], identity, 2);
    expect(clauses).toEqual(['"name" = $3']);
    expect(values).toEqual(["a"]);
  });

  test("resolves parameter placeholders before binding", () => {
    const resolve = (raw: unknown) => (typeof raw === "string" && raw.startsWith(":") ? `val-${raw.slice(1)}` : raw);
    const { clauses, values } = compileSqlFilters(
      [
        { column: "name", op: "contains", value: ":term" },
        { column: "id", op: "in", value: [":a", ":b"] },
      ],
      resolve,
    );
    expect(clauses).toEqual(['"name"::text ILIKE $1', '"id" IN ($2, $3)']);
    expect(values).toEqual(["%val-term%", "val-a", "val-b"]);
  });

  test("quotes identifiers with embedded double quotes", () => {
    const { clauses } = compileSqlFilters([{ column: 'we"ird', op: "eq", value: 1 }], identity);
    expect(clauses).toEqual(['"we""ird" = $1']);
  });

  test("rejects invalid filter shapes with VIEW_INVALID", () => {
    expect(
      codeOf(() =>
        compileSqlFilters([{ column: "name", op: "regex", value: "x" } as unknown as SqlViewFilter], identity),
      ),
    ).toBe("VIEW_INVALID");
    expect(codeOf(() => compileSqlFilters([{ column: "name", op: "eq" }], identity))).toBe("VIEW_INVALID");
    expect(codeOf(() => compileSqlFilters([{ column: "id", op: "in", value: "x" }], identity))).toBe("VIEW_INVALID");
    expect(codeOf(() => compileSqlFilters([{ column: "id", op: "in", value: [] }], identity))).toBe("VIEW_INVALID");
    expect(codeOf(() => compileSqlFilters([{ column: "email", op: "is_null", value: 1 }], identity))).toBe(
      "VIEW_INVALID",
    );
    expect(codeOf(() => compileSqlFilters([{ column: "", op: "eq", value: 1 }], identity))).toBe("VIEW_INVALID");
  });
});
