import { describe, expect, test } from "bun:test";
import { DEFAULT_FIELDS } from "@querydeck/types";
import { maskRows, maskValue, REDACTED } from "./fields.js";

const rows = [{ id: 1, password: "hunter2", email: "alice@example.com", nested: { api_key: "k" } }];

describe("field masking", () => {
  test("redacts secret-pattern fields recursively", () => {
    const out = maskRows(rows, DEFAULT_FIELDS, "users", "query");
    expect(out[0]!.id).toBe(1);
    expect(out[0]!.password).toBe(REDACTED);
    expect((out[0]!.nested as Record<string, unknown>).api_key).toBe(REDACTED);
    expect(out[0]!.email).toBe("alice@example.com");
  });

  test("partial mode keeps an email hint", () => {
    expect(maskValue("alice@example.com", "partial")).toBe("al***@example.com");
    expect(maskValue("+1 555 123 4567", "partial")).toBe("***4567");
  });

  test("allowlist redacts every field not listed", () => {
    const fields = { ...DEFAULT_FIELDS, allow: { users: ["id"] } };
    const out = maskRows(rows, fields, "users", "query");
    expect(out[0]!.id).toBe(1);
    expect(out[0]!.email).toBe(REDACTED);
    expect(out[0]!.password).toBe(REDACTED);
  });

  test("explicit deny always redacts, even for non-secret names", () => {
    const fields = { ...DEFAULT_FIELDS, deny: { users: ["email"] } };
    const out = maskRows(rows, fields, "users", "query");
    expect(out[0]!.email).toBe(REDACTED);
  });

  test("hash mode is stable and non-reversible-looking", () => {
    const a = maskValue("secret", "hash");
    const b = maskValue("secret", "hash");
    expect(a).toBe(b);
    expect(String(a)).toStartWith("sha256:");
  });
});
