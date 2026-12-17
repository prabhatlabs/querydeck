import { describe, expect, test } from "bun:test";
import { DatabaseSync } from "node:sqlite";
import { QueryDeckError, type Db } from "@querydeck/core";
import { DEFAULT_MONGO_POLICY } from "@querydeck/types";
import { validateMongoSavedViewForAgent } from "./service.js";

function dbWithPolicy(policy: unknown): Db {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE agent_policies (
    agent_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    policy_json TEXT NOT NULL,
    updated_at TEXT,
    PRIMARY KEY (agent_id, workspace_id)
  );`);
  db.prepare(`INSERT INTO agent_policies (agent_id, workspace_id, policy_json) VALUES (?, ?, ?)`).run(
    "a1",
    "ws-1",
    JSON.stringify(policy),
  );
  return db;
}

function mongoPolicy(patch: (policy: typeof DEFAULT_MONGO_POLICY) => void = () => {}) {
  const policy = structuredClone(DEFAULT_MONGO_POLICY);
  patch(policy);
  return policy;
}

function codeOf(fn: () => void): string | null {
  try {
    fn();
    return null;
  } catch (err) {
    return err instanceof QueryDeckError ? err.code : String(err);
  }
}

const findDef = {
  kind: "mongo-find" as const,
  db: "app",
  collection: "users",
  filter: { active: true },
  projection: { _id: 1 },
};

describe("validateMongoSavedViewForAgent", () => {
  test("accepts a find permitted by the default policy", () => {
    const db = dbWithPolicy(mongoPolicy());
    expect(codeOf(() => validateMongoSavedViewForAgent(db, "a1", "ws-1", findDef))).toBeNull();
  });

  test("rejects find when the operation is disabled", () => {
    const db = dbWithPolicy(mongoPolicy((p) => (p.operations.find = false)));
    expect(codeOf(() => validateMongoSavedViewForAgent(db, "a1", "ws-1", findDef))).toBe("POLICY_DENIED");
  });

  test("rejects a collection denied by object controls", () => {
    const db = dbWithPolicy(mongoPolicy((p) => p.controls.objects.tablesDeny.push("users")));
    expect(codeOf(() => validateMongoSavedViewForAgent(db, "a1", "ws-1", findDef))).toBe("OBJECT_DENIED");
  });

  test("rejects an empty filter when the policy requires non-empty filters", () => {
    const db = dbWithPolicy(mongoPolicy((p) => (p.mongo.find.emptyFilter = "deny")));
    expect(codeOf(() => validateMongoSavedViewForAgent(db, "a1", "ws-1", { ...findDef, filter: {} }))).toBe(
      "MONGO_EMPTY_FILTER",
    );
  });

  test("rejects aggregate when aggregate is disabled", () => {
    const db = dbWithPolicy(mongoPolicy((p) => (p.operations.aggregate = false)));
    const agg = {
      kind: "mongo-aggregate" as const,
      db: "app",
      collection: "users",
      pipeline: [{ $match: { active: true } }],
    };
    expect(codeOf(() => validateMongoSavedViewForAgent(db, "a1", "ws-1", agg))).toBe("POLICY_DENIED");
  });

  test("rejects blocked pipeline stages even when aggregate is allowed", () => {
    const db = dbWithPolicy(mongoPolicy());
    const agg = {
      kind: "mongo-aggregate" as const,
      db: "app",
      collection: "users",
      pipeline: [{ $out: "stolen" }],
    };
    expect(codeOf(() => validateMongoSavedViewForAgent(db, "a1", "ws-1", agg))).toBe("MONGO_PIPELINE_BLOCKED");
  });

  test("accepts an allowed aggregate pipeline", () => {
    const db = dbWithPolicy(mongoPolicy());
    const agg = {
      kind: "mongo-aggregate" as const,
      db: "app",
      collection: "users",
      pipeline: [{ $match: { active: true } }, { $limit: 10 }],
    };
    expect(codeOf(() => validateMongoSavedViewForAgent(db, "a1", "ws-1", agg))).toBeNull();
  });
});
