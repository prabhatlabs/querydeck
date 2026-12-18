import { describe, expect, test } from "bun:test";
import { resolveSchemaScope } from "./schemaScope";

describe("schema canvas scope resolution", () => {
  test("keeps a requested scope that exists", () => {
    expect(resolveSchemaScope("postgres", "app", ["public", "app"])).toBe("app");
    expect(resolveSchemaScope("mongodb", "analytics", ["admin", "analytics"])).toBe("analytics");
  });

  test("defaults postgres to public, then the first schema", () => {
    expect(resolveSchemaScope("postgres", null, ["app", "public"])).toBe("public");
    expect(resolveSchemaScope("postgres", "missing", ["app", "other"])).toBe("app");
  });

  test("defaults mongodb to the first database", () => {
    expect(resolveSchemaScope("mongodb", null, ["app", "analytics"])).toBe("app");
    expect(resolveSchemaScope("mongodb", "missing", ["app", "analytics"])).toBe("app");
  });

  test("returns null when there are no scopes", () => {
    expect(resolveSchemaScope("postgres", "public", [])).toBeNull();
    expect(resolveSchemaScope("mongodb", "app", [])).toBeNull();
  });
});
