// Minimal JSON scanner used by the shared JsonViewer.
//
// The JSON grammar is small enough to tokenize directly, so the viewer needs no
// highlighter dependency and no Monaco instance per JSON pane. Tokens are
// colored with the shared `--doc-*` theme tokens (see apps/web/src/index.css),
// which keeps the read-only JSON look consistent with the Mongo document tree.

export type JsonTokenType = "key" | "string" | "number" | "boolean" | "null" | "punctuation" | "plain";

export interface JsonToken {
  type: JsonTokenType;
  value: string;
}

const PUNCTUATION = new Set(["{", "}", "[", "]", ",", ":"]);
const WHITESPACE = new Set([" ", "\n", "\t", "\r"]);

/** Pretty-prints any value as JSON; never throws (circular values degrade to text). */
export function formatJson(value: unknown, indent = 2): string {
  if (value === undefined) return "";
  try {
    return JSON.stringify(value, null, indent) ?? "";
  } catch {
    try {
      return String(value);
    } catch {
      return "";
    }
  }
}

/** Splits JSON text into colored tokens. Invalid JSON is kept as plain text. */
export function tokenizeJson(text: string): JsonToken[] {
  const tokens: JsonToken[] = [];
  const push = (type: JsonTokenType, value: string): void => {
    const last = tokens[tokens.length - 1];
    if (last && last.type === type) last.value += value;
    else tokens.push({ type, value });
  };

  let i = 0;
  while (i < text.length) {
    const ch = text[i];

    if (WHITESPACE.has(ch)) {
      let end = i;
      while (end < text.length && WHITESPACE.has(text[end])) end++;
      push("plain", text.slice(i, end));
      i = end;
      continue;
    }

    if (ch === '"') {
      let end = i + 1;
      while (end < text.length) {
        if (text[end] === "\\") {
          end += 2;
          continue;
        }
        if (text[end] === '"') {
          end++;
          break;
        }
        end++;
      }
      // A string followed by a colon is an object key.
      let after = end;
      while (after < text.length && WHITESPACE.has(text[after])) after++;
      const isKey = text[after] === ":";
      push(isKey ? "key" : "string", text.slice(i, end));
      i = end;
      continue;
    }

    if (ch === "-" || (ch >= "0" && ch <= "9")) {
      let end = i;
      while (end < text.length && /[-+0-9.eE]/.test(text[end])) end++;
      push("number", text.slice(i, end));
      i = end;
      continue;
    }

    if (text.startsWith("true", i)) {
      push("boolean", "true");
      i += 4;
      continue;
    }

    if (text.startsWith("false", i)) {
      push("boolean", "false");
      i += 5;
      continue;
    }

    if (text.startsWith("null", i)) {
      push("null", "null");
      i += 4;
      continue;
    }

    if (PUNCTUATION.has(ch)) {
      push("punctuation", ch);
      i++;
      continue;
    }

    // Not valid JSON — keep the character so nothing is silently dropped.
    push("plain", ch);
    i++;
  }

  return tokens;
}
