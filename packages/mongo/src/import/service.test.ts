import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "@querydeck/core";
import { MongoImportQuerySchema } from "@querydeck/types/zod";
import {
  findDuplicateMongoId,
  inferMongoCsvValue,
  parseMongoImportDocs,
  planMongoImportOps,
  summarizeMongoBulkCounters,
  validateMongoImportDocs,
} from "./service.js";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof QueryDeckError ? error.code : "OTHER";
  }
  return "NONE";
}

describe("parseMongoImportDocs", () => {
  test("parses JSON arrays and NDJSON into documents", () => {
    expect(parseMongoImportDocs({ format: "json", data: '[{"a":1},{"b":true}]' })).toEqual([
      { a: 1 },
      { b: true },
    ]);
    expect(
      parseMongoImportDocs({ format: "ndjson", data: '{"a":1}\n\n{"b":2}\r\n' }),
    ).toEqual([{ a: 1 }, { b: 2 }]);
    expect(codeOf(() => parseMongoImportDocs({ format: "json", data: "{}" }))).toBe("INVALID_IMPORT");
    expect(codeOf(() => parseMongoImportDocs({ format: "json", data: "[]" }))).toBe("INVALID_IMPORT");
    expect(codeOf(() => parseMongoImportDocs({ format: "ndjson", data: '{"a":1}\nnot-json' }))).toBe(
      "INVALID_IMPORT",
    );
    expect(codeOf(() => parseMongoImportDocs({ format: "ndjson", data: "123" }))).toBe("INVALID_IMPORT");
  });

  test("maps CSV headers to fields with optional null handling and type inference", () => {
    const csv = 'name,age,active,zip,note\nAda,36,true,00123,\n';
    expect(parseMongoImportDocs({ format: "csv", data: csv, emptyAsNull: true, inferTypes: true })).toEqual([
      { name: "Ada", age: 36, active: true, zip: "00123", note: null },
    ]);
    expect(parseMongoImportDocs({ format: "csv", data: csv, emptyAsNull: false, inferTypes: false })).toEqual([
      { name: "Ada", age: "36", active: "true", zip: "00123", note: "" },
    ]);
  });

  test("infers only simple, safe scalar types", () => {
    expect(inferMongoCsvValue("0", true, true)).toBe(0);
    expect(inferMongoCsvValue("-1.5e2", true, true)).toBe(-150);
    expect(inferMongoCsvValue("007", true, true)).toBe("007");
    expect(inferMongoCsvValue("false", true, true)).toBe(false);
    expect(inferMongoCsvValue("null", true, true)).toBeNull();
    expect(inferMongoCsvValue("null", true, false)).toBeNull();
    expect(inferMongoCsvValue("", true, false)).toBe("");
    expect(inferMongoCsvValue("abc", true, true)).toBe("abc");
  });

  test("supports headerless CSV only with explicit columns", () => {
    expect(
      parseMongoImportDocs({ format: "csv", data: "Ada,36\n", header: false, columns: ["name", "age"] }),
    ).toEqual([{ name: "Ada", age: "36" }]);
    expect(codeOf(() => parseMongoImportDocs({ format: "csv", data: "Ada,36\n", header: false }))).toBe(
      "INVALID_IMPORT",
    );
  });

  test("rejects malformed CSV shapes", () => {
    expect(codeOf(() => parseMongoImportDocs({ format: "csv", data: "a,a\n1,2\n" }))).toBe("INVALID_IMPORT");
    expect(codeOf(() => parseMongoImportDocs({ format: "csv", data: "a,b\n1\n" }))).toBe("INVALID_IMPORT");
    expect(codeOf(() => parseMongoImportDocs({ format: "csv", data: "a\n" }))).toBe("INVALID_IMPORT");
    expect(codeOf(() => parseMongoImportDocs({ format: "csv", data: 'a\n"x' }))).toBe("INVALID_IMPORT");
  });
});

describe("validateMongoImportDocs", () => {
  test("blocks JavaScript evaluation keys in documents", () => {
    expect(() => validateMongoImportDocs([{ ok: 1 }])).not.toThrow();
    const code = codeOf(() => validateMongoImportDocs([{ $where: "sleep(1000)" }]));
    expect(code).toBe("MONGO_DOCUMENT_BLOCKED");
  });
});

describe("conflict planning", () => {
  test("detects duplicate _id values including structurally equal objects", () => {
    expect(findDuplicateMongoId([{ _id: 1 }, { _id: 2 }])).toBeNull();
    expect(findDuplicateMongoId([{ _id: "1" }, { _id: 1 }])).toBeNull();
    expect(findDuplicateMongoId([{ _id: 1 }, { _id: 1 }])).toBe("1");
    expect(findDuplicateMongoId([{ _id: { a: 1, b: 2 } }, { _id: { b: 2, a: 1 } }])).toBe('{"a":1,"b":2}');
    expect(findDuplicateMongoId([{ a: 1 }, { a: 1 }])).toBeNull();
  });

  test("plans insert/skip/upsert operations by conflict mode", () => {
    const docs = [{ _id: "a", x: 1 }, { x: 2 }];
    expect(planMongoImportOps(docs, "error").map((op) => op.kind)).toEqual(["insert", "insert"]);
    expect(planMongoImportOps(docs, "skip").map((op) => op.kind)).toEqual(["skipIfExists", "insert"]);
    expect(planMongoImportOps(docs, "upsert").map((op) => op.kind)).toEqual(["upsertReplace", "insert"]);
  });

  test("summarizes bulk write counters for each mode", () => {
    const counters = [{ insertedCount: 1, matchedCount: 2, upsertedCount: 3 }];
    expect(summarizeMongoBulkCounters("error", counters)).toEqual({ inserted: 1, updated: 0, skipped: 0 });
    expect(summarizeMongoBulkCounters("skip", counters)).toEqual({ inserted: 4, updated: 0, skipped: 2 });
    expect(summarizeMongoBulkCounters("upsert", counters)).toEqual({ inserted: 4, updated: 2, skipped: 0 });
  });
});

describe("MongoImportQuerySchema", () => {
  const base = { workspace: "w", db: "app", collection: "orders" };

  test("applies defaults and parses options", () => {
    expect(MongoImportQuerySchema.parse(base)).toMatchObject({
      format: "csv",
      conflict: "error",
      header: true,
      emptyAsNull: true,
      inferTypes: false,
    });
    expect(
      MongoImportQuerySchema.parse({
        ...base,
        format: "ndjson",
        conflict: "upsert",
        columns: '["a","b"]',
        header: "false",
        emptyAsNull: "false",
        inferTypes: "true",
      }),
    ).toEqual({
      ...base,
      format: "ndjson",
      conflict: "upsert",
      columns: ["a", "b"],
      header: false,
      emptyAsNull: false,
      inferTypes: true,
    });
  });

  test("rejects invalid collection names, formats and conflicts", () => {
    expect(MongoImportQuerySchema.safeParse({ ...base, collection: "system.users" }).success).toBe(false);
    expect(MongoImportQuerySchema.safeParse({ ...base, format: "xml" }).success).toBe(false);
    expect(MongoImportQuerySchema.safeParse({ ...base, conflict: "merge" }).success).toBe(false);
    expect(MongoImportQuerySchema.safeParse({ ...base, columns: "{}" }).success).toBe(false);
  });
});
