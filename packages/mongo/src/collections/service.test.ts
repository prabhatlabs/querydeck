import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "@querydeck/core";
import { MongoCreateCollectionSchema, MongoDropCollectionSchema } from "@querydeck/types/zod";
import { validateCollectionName } from "./service.js";

describe("collection creation", () => {
  test("accepts ordinary collection names", () => {
    expect(() => validateCollectionName("orders")).not.toThrow();
    expect(() => validateCollectionName("user.events")).not.toThrow();
  });

  test("rejects invalid and system collection names", () => {
    for (const name of ["", "bad\0name", "price$", "system.users"]) {
      try {
        validateCollectionName(name);
        expect.unreachable("expected invalid collection name to fail");
      } catch (error) {
        expect(error).toBeInstanceOf(QueryDeckError);
        expect((error as QueryDeckError).code).toBe("INVALID_IDENTIFIER");
      }
    }
  });

  test("validates create-collection requests at the API boundary", () => {
    const base = { workspace: "workspace-id", db: "app", collection: "orders" };
    expect(MongoCreateCollectionSchema.safeParse(base).success).toBe(true);
    expect(MongoCreateCollectionSchema.safeParse({ ...base, collection: "system.users" }).success).toBe(false);
    expect(MongoCreateCollectionSchema.safeParse({ ...base, db: "" }).success).toBe(false);
  });

  test("validates drop-collection requests at the API boundary", () => {
    const base = { workspace: "workspace-id", db: "app", collection: "orders" };
    expect(MongoDropCollectionSchema.safeParse(base).success).toBe(true);
    expect(MongoDropCollectionSchema.safeParse({ ...base, collection: "bad$name" }).success).toBe(false);
    expect(MongoDropCollectionSchema.safeParse({ ...base, db: "" }).success).toBe(false);
  });
});
