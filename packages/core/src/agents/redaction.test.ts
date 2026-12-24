import { describe, expect, test } from "bun:test";
import { sanitizeAgentResult, sanitizeAgentText } from "./redaction.js";

describe("sanitizeAgentResult", () => {
  test("redacts credential-like keys recursively, including arrays", () => {
    const input = {
      regNo: "STUD1338",
      password: "$2b$10$hash",
      passwordRecoverable: "plain-text",
      googleSub: "115969...",
      nested: [{ apiKey: "abc", keep: 1 }, { Authorization: "Bearer x" }],
    };
    const out = sanitizeAgentResult(input) as Record<string, unknown>;
    expect(out.regNo).toBe("STUD1338");
    expect(out.password).toBe("[REDACTED]");
    expect(out.passwordRecoverable).toBe("[REDACTED]");
    expect(out.googleSub).toBe("[REDACTED]");
    const nested = out.nested as Array<Record<string, unknown>>;
    expect(nested[0]!.apiKey).toBe("[REDACTED]");
    expect(nested[0]!.keep).toBe(1);
    expect(nested[1]!.Authorization).toBe("[REDACTED]");
  });

  test("leaves non-sensitive fields and values untouched", () => {
    const input = { name: "Test", authTokenVersion: 27, passwordChangedAt: "2026-08-31", active: true, n: null };
    expect(sanitizeAgentResult(input)).toEqual(input);
  });

  test("caps hostile nesting depth", () => {
    let nested: unknown = { value: 1 };
    for (let i = 0; i < 100; i++) nested = { deeper: nested };
    expect(() => JSON.stringify(sanitizeAgentResult(nested))).not.toThrow();
  });
});

describe("sanitizeAgentText", () => {
  test("scrubs JSON tool results", () => {
    const raw = JSON.stringify({
      documents: [{ _id: "1", name: "A", password: "hash", passwordRecoverable: "pw" }],
      total: 1,
    });
    const out = JSON.parse(sanitizeAgentText(raw)) as { documents: Array<Record<string, unknown>>; total: number };
    expect(out.documents[0]!.name).toBe("A");
    expect(out.documents[0]!.password).toBe("[REDACTED]");
    expect(out.documents[0]!.passwordRecoverable).toBe("[REDACTED]");
    expect(out.total).toBe(1);
  });

  test("passes non-JSON text through unchanged", () => {
    const plain = "rate limit exceeded — retry shortly";
    expect(sanitizeAgentText(plain)).toBe(plain);
  });

  test("does not mutate the source object", () => {
    const source = { password: "secret", keep: "yes" };
    sanitizeAgentResult(source);
    expect(source.password).toBe("secret");
  });

  test("dataPaths sanitizes row payloads without corrupting metadata definitions", () => {
    const raw = JSON.stringify({
      rows: [{ id: 1, password: "hash" }],
      definition: { pipeline: [{ $project: { secret: 1, name: 1 } }] },
    });
    const out = JSON.parse(sanitizeAgentText(raw, ["rows"])) as {
      rows: Array<Record<string, unknown>>;
      definition: { pipeline: Array<Record<string, unknown>> };
    };
    expect(out.rows[0]!.password).toBe("[REDACTED]");
    expect(out.definition.pipeline[0]!.$project).toEqual({ secret: 1, name: 1 });
  });
});
