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
