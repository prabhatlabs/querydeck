import { describe, expect, test } from "bun:test";
import { activeColumnFilters, filterResultRows } from "./resultFilter";

const rows = [
  { id: 1, name: "Alice", meta: { role: "admin" }, note: null },
  { id: 2, name: "bob", meta: { role: "user" }, note: "hello" },
  { id: 3, name: "Carol", meta: { role: "Admin" }, note: "NULLISH" },
];

describe("filterResultRows", () => {
  test("no filters returns the same rows", () => {
    expect(filterResultRows(rows, {})).toBe(rows);
    expect(filterResultRows(rows, { name: "   " })).toBe(rows);
  });

  test("matches case-insensitively per column", () => {
    expect(filterResultRows(rows, { name: "ali" }).map((r) => r.id)).toEqual([1]);
    expect(filterResultRows(rows, { name: "BOB" }).map((r) => r.id)).toEqual([2]);
  });

  test("combines columns with AND", () => {
    expect(filterResultRows(rows, { name: "a", "meta.role": "" }).map((r) => r.id)).toEqual([1, 3]);
    expect(filterResultRows(rows, { name: "a", note: "null" }).map((r) => r.id)).toEqual([1, 3]);
  });

  test("serializes object values before matching", () => {
    expect(filterResultRows(rows, { meta: "admin" }).map((r) => r.id)).toEqual([1, 3]);
  });

  test("NULL cells are searchable as the literal text", () => {
    expect(filterResultRows(rows, { note: "null" }).map((r) => r.id)).toEqual([1, 3]);
  });

  test("numbers match by their string form", () => {
    expect(filterResultRows(rows, { id: "2" }).map((r) => r.id)).toEqual([2]);
  });

  test("activeColumnFilters trims and drops empties", () => {
    expect(activeColumnFilters({ a: " x ", b: "  ", c: "y" })).toEqual([
      ["a", "x"],
      ["c", "y"],
    ]);
  });
});
