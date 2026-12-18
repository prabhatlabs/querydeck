import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "@querydeck/core";
import { compileSqlPlaceholders } from "./placeholders.js";

function codeOf(fn: () => void): string | null {
  try {
    fn();
    return null;
  } catch (err) {
    return err instanceof QueryDeckError ? err.code : String(err);
  }
}

describe("compileSqlPlaceholders", () => {
  test("rewrites named placeholders in first-occurrence order and reuses duplicates", () => {
    const compiled = compileSqlPlaceholders(
      "SELECT id FROM public.users WHERE name ILIKE :term AND id = :id OR email = :term",
    );
    expect(compiled.sql).toBe(
      "SELECT id FROM public.users WHERE name ILIKE $1 AND id = $2 OR email = $1",
    );
    expect(compiled.names).toEqual(["term", "id"]);
  });

  test("leaves :: casts untouched and rewrites adjacent placeholders", () => {
    const compiled = compileSqlPlaceholders("SELECT :id::int::text, :name::varchar FROM t");
    expect(compiled.sql).toBe("SELECT $1::int::text, $2::varchar FROM t");
    expect(compiled.names).toEqual(["id", "name"]);
  });

  test("does not touch placeholders inside strings, identifiers, comments or dollar quotes", () => {
    const sql = [
      "SELECT ':notParam', E'\\':alsoNot', \"col:name\", $$:body$$, $tag$:tagged$tag$",
      "-- :lineComment",
      "/* outer /* nested :block */ :stillComment */",
      "WHERE id = :id",
    ].join("\n");
    const compiled = compileSqlPlaceholders(sql);
    expect(compiled.names).toEqual(["id"]);
    expect(compiled.sql).toContain("':notParam'");
    expect(compiled.sql).toContain("E'\\':alsoNot'");
    expect(compiled.sql).toContain('"col:name"');
    expect(compiled.sql).toContain("$$:body$$");
    expect(compiled.sql).toContain("$tag$:tagged$tag$");
    expect(compiled.sql).toContain("-- :lineComment");
    expect(compiled.sql).toContain(":block */ :stillComment");
    expect(compiled.sql).toContain("WHERE id = $1");
  });

  test("does not rewrite slices or dollar signs inside identifiers", () => {
    const compiled = compileSqlPlaceholders("SELECT arr[lo:hi], a$b$c FROM t WHERE x = :x");
    expect(compiled.sql).toBe("SELECT arr[lo:hi], a$b$c FROM t WHERE x = $1");
    expect(compiled.names).toEqual(["x"]);
  });

  test("rejects raw positional $n placeholders", () => {
    expect(codeOf(() => compileSqlPlaceholders("SELECT id FROM public.users WHERE id = $1"))).toBe("VIEW_INVALID");
  });
});
