import { describe, expect, test } from "bun:test";
import { formatSql } from "./sqlFormat";

describe("SQL formatting", () => {
  test("formats a simple query with keywords and clauses on separate lines", () => {
    const formatted = formatSql("select id, email from users where id = 1");
    expect(formatted).toContain("SELECT");
    expect(formatted).toContain("\nFROM");
    expect(formatted).toContain("\nWHERE");
  });

  test("keeps quoted strings intact", () => {
    expect(formatSql("select 'hello world' as greeting")).toContain("'hello world'");
  });
});
