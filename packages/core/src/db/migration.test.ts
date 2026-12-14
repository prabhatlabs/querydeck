import { describe, expect, test } from "bun:test";
import { DEFAULT_SQL_POLICY } from "@querydeck/types";
import { SqlPolicySchema } from "@querydeck/types/zod";
import { memoryDb } from "../testing/db.js";
import { migrateToPolicyOnlyGate } from "./migrations.js";

// A stored policy from the v2 era: it still carries the removed keys, and the
// schema is .strict() — so without the migration the agent would silently fall
// back to the read-only default and lose every write it was granted.
const LEGACY_POLICY = {
  ...structuredClone(DEFAULT_SQL_POLICY),
  controls: { ...structuredClone(DEFAULT_SQL_POLICY.controls), requireConfirm: true },
  elevated: {
    ...structuredClone(DEFAULT_SQL_POLICY.elevated),
    requiresApproval: true,
    prodRequiresApproval: true,
  },
};

function legacyDb() {
  const db = memoryDb();
  db.prepare(`INSERT INTO workspaces (id, name, engine) VALUES ('ws-1', 'ws-1', 'postgres')`).run();
  db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES ('a1', 'a1', 'hash-a1')`).run();
  db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id, approval_status) VALUES (?, ?, 'pending')`).run(
    "a1",
    "ws-1",
  );
  db.prepare(`INSERT INTO agent_policies (agent_id, workspace_id, policy_json) VALUES (?, ?, ?)`).run(
    "a1",
    "ws-1",
    JSON.stringify(LEGACY_POLICY),
  );
  db.prepare(`INSERT INTO policy_versions (agent_id, workspace_id, policy_json) VALUES (?, ?, ?)`).run(
    "a1",
    "ws-1",
    JSON.stringify(LEGACY_POLICY),
  );
  return db;
}

describe("stored policy migration", () => {
  test("the removed v2 keys are stripped so the policy still validates", () => {
    const db = legacyDb();
    migrateToPolicyOnlyGate(db);

    const row = db
      .prepare(`SELECT policy_json FROM agent_policies WHERE agent_id = ? AND workspace_id = ?`)
      .get("a1", "ws-1") as { policy_json: string };
    const parsed = SqlPolicySchema.safeParse(JSON.parse(row.policy_json));

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const policy = parsed.data as { controls: Record<string, unknown>; elevated: Record<string, unknown> };
      expect(policy.controls.requireConfirm).toBeUndefined();
      expect(policy.elevated.requiresApproval).toBeUndefined();
      expect(policy.elevated.prodRequiresApproval).toBeUndefined();
    }
  });

  test("the version history is migrated too", () => {
    const db = legacyDb();
    migrateToPolicyOnlyGate(db);

    const row = db.prepare(`SELECT policy_json FROM policy_versions WHERE agent_id = ?`).get("a1") as {
      policy_json: string;
    };
    const parsed = SqlPolicySchema.safeParse(JSON.parse(row.policy_json));
    expect(parsed.success).toBe(true);
  });

  test("a binding pending approval becomes effective", () => {
    const db = legacyDb();
    migrateToPolicyOnlyGate(db);

    const row = db
      .prepare(`SELECT approval_status FROM agent_workspaces WHERE agent_id = ? AND workspace_id = ?`)
      .get("a1", "ws-1") as { approval_status: string };
    expect(row.approval_status).toBe("approved");
  });

  test("the migration is idempotent", () => {
    const db = legacyDb();
    migrateToPolicyOnlyGate(db);
    const first = db.prepare(`SELECT policy_json FROM agent_policies WHERE agent_id = ?`).get("a1") as {
      policy_json: string;
    };
    migrateToPolicyOnlyGate(db);
    const second = db.prepare(`SELECT policy_json FROM agent_policies WHERE agent_id = ?`).get("a1") as {
      policy_json: string;
    };
    expect(second.policy_json).toBe(first.policy_json);
  });
});
