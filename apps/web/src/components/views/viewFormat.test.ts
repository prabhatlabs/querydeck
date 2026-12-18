import { describe, expect, test } from "bun:test";
import { parseViewDraft, parseViewParams } from "./viewFormat";

describe("parseViewParams", () => {
  test("parses parameter definitions and treats blank input as an empty array", () => {
    expect(parseViewParams("")).toEqual({ params: [] });
    expect(parseViewParams("  ")).toEqual({ params: [] });
    expect(parseViewParams('[{"name":"id","type":"string","required":true}]')).toEqual({
      params: [{ name: "id", type: "string", required: true }],
    });
  });

  test("reports invalid parameter JSON", () => {
    const result = parseViewParams("[");
    expect("issues" in result).toBe(true);
    if ("issues" in result) {
      expect(result.issues[0]).toStartWith("Parameters: ");
    }
  });
});

describe("parseViewDraft", () => {
  test("combines engine definition parsing with shared parameter parsing", () => {
    const draft = { sqlText: "SELECT 1", db: "", collection: "", pipelineText: "[]" };
    expect(parseViewDraft("postgres", draft, '[{"name":"id","type":"string"}]')).toEqual({
      definition: { sql: "SELECT 1" },
      params: [{ name: "id", type: "string" }],
    });
  });

  test("reports definition and parameter issues together", () => {
    const draft = { sqlText: "  ", db: "", collection: "", pipelineText: "[]" };
    const result = parseViewDraft("postgres", draft, "[");
    expect("issues" in result).toBe(true);
    if ("issues" in result) {
      expect(result.issues).toHaveLength(2);
      expect(result.issues[0]).toBe("SQL: enter a SQL statement");
      expect(result.issues[1]).toStartWith("Parameters: ");
    }
  });
});
