import { describe, expect, test } from "bun:test";
import { DatabaseSync } from "node:sqlite";
import { QueryDeckError, type Db } from "@querydeck/core";
import { DEFAULT_SQL_POLICY } from "@querydeck/types";
import { validateSqlSavedViewForAgent } from "./service.js";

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

function sqlPolicy(patch: (policy: typeof DEFAULT_SQL_POLICY) => void = () => {}) {
  const policy = structuredClone(DEFAULT_SQL_POLICY);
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

const def = { sql: "SELECT id FROM public.users" };

describe("validateSqlSavedViewForAgent", () => {
  test("accepts a read-only SQL view permitted by the default policy", () => {
    const db = dbWithPolicy(sqlPolicy());
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", def))).toBeNull();
  });

  test("rejects a workspace without read access", () => {
    const db = dbWithPolicy(sqlPolicy((p) => (p.operations.read = false)));
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", def))).toBe("POLICY_DENIED");
  });

  test("rejects a table denied by table scopes", () => {
    const db = dbWithPolicy(
      sqlPolicy((p) => {
        p.scopes = [
          {
            scope: "table",
            schema: "public",
            table: "secrets",
            operations: { read: false, insert: false, update: false, delete: false, ddl: false },
          },
        ];
      }),
    );
    expect(
      codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", { sql: "SELECT id FROM public.secrets" })),
    ).toBe("POLICY_DENIED");
  });

  test("rejects an object denied by the object controls", () => {
    const db = dbWithPolicy(sqlPolicy((p) => p.controls.objects.tablesDeny.push("users")));
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", def))).toBe("OBJECT_DENIED");
  });

  test("rejects SELECT * when forbidSelectStar is enabled, accepts explicit columns", () => {
    const db = dbWithPolicy(sqlPolicy((p) => (p.controls.fields.forbidSelectStar = true)));
    const star = { sql: "SELECT * FROM public.users" };
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", star))).toBe("SELECT_STAR_DENIED");
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", def))).toBeNull();
  });

  test("accepts a parameterized read-only SQL view with named placeholders", () => {
    const db = dbWithPolicy(sqlPolicy());
    const params = [{ name: "term", type: "string" as const, required: true }];
    const raw = { sql: "SELECT id FROM public.users WHERE name ILIKE :term OR email ILIKE :term" };
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", raw, params))).toBeNull();
  });

  test("rejects write, multi-statement and locking SQL views", () => {
    const db = dbWithPolicy(sqlPolicy());
    const del = { sql: "DELETE FROM public.users" };
    const multi = { sql: "SELECT 1; SELECT 2" };
    const locking = { sql: "SELECT id FROM public.users FOR UPDATE" };
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", del))).toBe("VIEW_INVALID");
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", multi))).toBe("VIEW_INVALID");
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", locking))).toBe("VIEW_INVALID");
  });

  test("rejects SQL referencing an undeclared placeholder", () => {
    const db = dbWithPolicy(sqlPolicy());
    const raw = { sql: "SELECT id FROM public.users WHERE id = :missing" };
    const params = [{ name: "id", type: "number" as const }];
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", raw, params))).toBe("VIEW_PARAM_UNKNOWN");
  });

  test("rejects raw positional placeholders in saved-view SQL", () => {
    const db = dbWithPolicy(sqlPolicy());
    const raw = { sql: "SELECT id FROM public.users WHERE id = $1" };
    const params = [{ name: "id", type: "number" as const }];
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", raw, params))).toBe("VIEW_INVALID");
  });

  test("allows declared parameters that are not referenced", () => {
    const db = dbWithPolicy(sqlPolicy());
    const raw = { sql: "SELECT id FROM public.users WHERE id = :id" };
    const params = [
      { name: "id", type: "number" as const },
      { name: "unused", type: "string" as const },
    ];
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", raw, params))).toBeNull();
  });

  test("rejects an empty SQL string", () => {
    const db = dbWithPolicy(sqlPolicy());
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", { sql: "   " }))).toBe("VIEW_INVALID");
  });
});
