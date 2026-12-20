import { describe, expect, test } from "bun:test";
import { sqlCompletions, trailingQualifier } from "./sqlCompletion";

const meta = [
  { schema: "public", table: "users", column: "id", dataType: "uuid" },
  { schema: "public", table: "users", column: "email", dataType: "text" },
  { schema: "public", table: "orders", column: "id", dataType: "uuid" },
  { schema: "sales", table: "leads", column: "name", dataType: "text" },
];

describe("SQL completion", () => {
  test("detects a trailing qualifier", () => {
    expect(trailingQualifier("SELECT * FROM users.")).toBe("users");
    expect(trailingQualifier("SELECT * FROM public.")).toBe("public");
    expect(trailingQualifier("SELECT * FROM users ")).toBeNull();
  });

  test("suggests schemas and tables at the top level", () => {
    const labels = sqlCompletions(meta, null).map((c) => `${c.kind}:${c.label}`);
    expect(labels).toContain("schema:public");
    expect(labels).toContain("schema:sales");
    expect(labels).toContain("table:users");
    expect(labels).toContain("table:leads");
  });

  test("suggests keywords and functions at the top level", () => {
    const labels = sqlCompletions(meta, null).map((c) => `${c.kind}:${c.label}`);
    expect(labels).toContain("keyword:SELECT");
    expect(labels).toContain("keyword:ORDER BY");
    expect(labels).toContain("function:count");
    expect(labels).toContain("function:coalesce");
  });

  test("a table named like a keyword is suggested once, as the table", () => {
    const shadow = [{ schema: "public", table: "count", column: "id", dataType: "int" }];
    const matches = sqlCompletions(shadow, null).filter((c) => c.label === "count");
    expect(matches).toEqual([{ label: "count", kind: "table" }]);
  });

  test("no keywords or functions when completing after a qualifier", () => {
    expect(sqlCompletions(meta, "users").every((c) => c.kind === "column")).toBe(true);
  });

  test("suggests columns for a table qualifier with their types", () => {
    expect(sqlCompletions(meta, "users")).toEqual([
      { label: "id", kind: "column", detail: "uuid" },
      { label: "email", kind: "column", detail: "text" },
    ]);
  });

  test("suggests tables for a schema qualifier", () => {
    expect(sqlCompletions(meta, "sales")).toEqual([{ label: "leads", kind: "table" }]);
    expect(sqlCompletions(meta, "unknown")).toEqual([]);
  });
});
