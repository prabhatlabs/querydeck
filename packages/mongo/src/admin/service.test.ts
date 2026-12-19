import { describe, expect, test } from "bun:test";
import {
  DEFAULT_MONGO_CONTROLS,
  DEFAULT_SQL_CONTROLS,
  applyPolicyPreset,
  DEFAULT_MONGO_POLICY,
  DEFAULT_SQL_POLICY,
} from "@querydeck/types";
import {
  MongoCreateIndexSchema,
  MongoDropDatabaseSchema,
  MongoDropIndexSchema,
  MongoExplainSchema,
  MongoPolicySchema,
  MongoRenameCollectionSchema,
} from "@querydeck/types/zod";

describe("Mongo admin request validation", () => {
  test("validates index creation keys and directions", () => {
    const base = {
      workspace: "w",
      db: "app",
      collection: "orders",
      keys: [{ field: "createdAt", direction: -1 }],
    };
    expect(MongoCreateIndexSchema.safeParse(base).success).toBe(true);
    expect(MongoCreateIndexSchema.safeParse({ ...base, keys: [] }).success).toBe(false);
    expect(MongoCreateIndexSchema.safeParse({ ...base, keys: [{ field: "$bad", direction: 1 }] }).success).toBe(false);
    expect(MongoCreateIndexSchema.safeParse({ ...base, keys: [{ field: "a", direction: 2 }] }).success).toBe(false);
  });

  test("validates drop index, drop database and rename collection", () => {
    expect(MongoDropIndexSchema.safeParse({ workspace: "w", db: "app", collection: "orders", name: "_id_" }).success).toBe(
      true,
    );
    expect(MongoDropDatabaseSchema.safeParse({ workspace: "w", db: "app" }).success).toBe(true);
    expect(MongoDropDatabaseSchema.safeParse({ workspace: "w", db: "" }).success).toBe(false);
    expect(
      MongoRenameCollectionSchema.safeParse({ workspace: "w", db: "app", collection: "orders", newName: "sales" })
        .success,
    ).toBe(true);
    expect(
      MongoRenameCollectionSchema.safeParse({ workspace: "w", db: "app", collection: "orders", newName: "bad$name" })
        .success,
    ).toBe(false);
  });

  test("validates explain mode and payload shapes", () => {
    expect(
      MongoExplainSchema.safeParse({
        workspace: "w",
        db: "app",
        collection: "orders",
        mode: "find",
        filter: { status: "open" },
      }).success,
    ).toBe(true);
    expect(
      MongoExplainSchema.safeParse({
        workspace: "w",
        db: "app",
        collection: "orders",
        mode: "aggregate",
        pipeline: [{ $match: {} }],
      }).success,
    ).toBe(true);
    expect(
      MongoExplainSchema.safeParse({ workspace: "w", db: "app", collection: "orders", mode: "other" }).success,
    ).toBe(false);
  });
});

describe("Mongo admin policy defaults", () => {
  test("admin switches default off and legacy policies without the new keys still validate", () => {
    expect(DEFAULT_MONGO_CONTROLS.admin.indexes).toBe(false);
    expect(DEFAULT_MONGO_CONTROLS.admin.dropDatabase).toBe(false);
    expect(DEFAULT_MONGO_CONTROLS.admin.renameCollection).toBe(false);
    const legacy = structuredClone(DEFAULT_MONGO_POLICY) as unknown as {
      mongo: { admin: Record<string, boolean> };
    };
    delete legacy.mongo.admin.dropDatabase;
    delete legacy.mongo.admin.renameCollection;
    const parsed = MongoPolicySchema.safeParse(legacy);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.mongo.admin.dropDatabase).toBe(false);
      expect(parsed.data.mongo.admin.renameCollection).toBe(false);
    }
  });

  test("presets keep admin switches off", () => {
    for (const preset of ["read-analytics", "support-lookup", "ops-write", "prod-read"] as const) {
      const applied = applyPolicyPreset(structuredClone(DEFAULT_MONGO_POLICY), preset);
      expect("mongo" in applied ? applied.mongo.admin.indexes : true).toBe(false);
    }
    expect(DEFAULT_SQL_CONTROLS.writes.truncate).toBe(false);
    expect(DEFAULT_SQL_POLICY.operations.ddl).toBe(false);
  });
});
