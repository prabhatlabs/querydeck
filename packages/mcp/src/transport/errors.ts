// Structured MCP tool errors: agents need stable machine-readable codes, not
// string-matching prose. The SDK catches thrown errors and turns them into plain
// text; common.ts wraps handlers/results with these helpers.
import { QueryDeckError, errorMessage } from "@querydeck/core";

export interface StructuredToolResult {
  isError: true;
  content: Array<{ type: "text"; text: string }>;
}

export function structuredToolResult(error: string, message: string): StructuredToolResult {
  return { isError: true, content: [{ type: "text", text: JSON.stringify({ error, message }) }] };
}

/** Convert a thrown service/tool error into a structured MCP tool result. */
export function toolErrorResult(err: unknown): StructuredToolResult {
  const code = err instanceof QueryDeckError ? err.code : "TOOL_ERROR";
  return structuredToolResult(code, errorMessage(err));
}

/** True when tool text is already a structured { error, message } payload. */
export function isStructuredToolText(text: string | undefined): boolean {
  if (!text) return false;
  try {
    const parsed = JSON.parse(text) as { error?: unknown; message?: unknown };
    return typeof parsed?.error === "string" && typeof parsed?.message === "string";
  } catch {
    return false;
  }
}

/** Convert SDK-generated plain-text failures (validation / unknown tool) into structured payloads. */
export function sdkErrorResult(text: string): StructuredToolResult {
  if (isStructuredToolText(text)) {
    return { isError: true, content: [{ type: "text", text }] };
  }
  const error = /Tool .* not found/i.test(text)
    ? "UNKNOWN_TOOL"
    : /Input validation error|Invalid arguments/i.test(text)
      ? "INVALID_ARGUMENTS"
      : "TOOL_ERROR";
  return structuredToolResult(error, text);
}
