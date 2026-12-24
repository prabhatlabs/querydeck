import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "@querydeck/core";
import { isStructuredToolText, sdkErrorResult, toolErrorResult } from "./errors.js";

function parseText(result: { content: Array<{ text: string }> }) {
  return JSON.parse(result.content[0]!.text) as { error: string; message: string };
}

describe("structured MCP tool errors", () => {
  test("preserves QueryDeckError codes in a structured payload", () => {
    const result = toolErrorResult(QueryDeckError.blocked("write denied by policy", "POLICY_DENIED", 403));
    expect(result.isError).toBe(true);
    expect(parseText(result)).toEqual({ error: "POLICY_DENIED", message: "write denied by policy" });
    expect(isStructuredToolText(result.content[0]!.text)).toBe(true);
  });

  test("converts SDK validation and unknown-tool failures into structured codes", () => {
    const validation = sdkErrorResult("MCP error -32602: Input validation error: Invalid arguments for tool x");
    expect(parseText(validation).error).toBe("INVALID_ARGUMENTS");
    const unknown = sdkErrorResult("MCP error -32602: Tool no_such_tool not found");
    expect(parseText(unknown).error).toBe("UNKNOWN_TOOL");
  });

  test("does not double-wrap an already structured payload", () => {
    const original = toolErrorResult(new QueryDeckError("boom", "BOOM", 500));
    const again = sdkErrorResult(original.content[0]!.text);
    expect(parseText(again)).toEqual({ error: "BOOM", message: "boom" });
  });
});
