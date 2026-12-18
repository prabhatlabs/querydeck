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

const def = { kind: "sql-table" as const, schema: "public", table: "users", columns: ["id"] };

describe("validateSqlSavedViewForAgent", () => {
  test("accepts a read view permitted by the default policy", () => {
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
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", { ...def, table: "secrets" }))).toBe(
      "POLICY_DENIED",
    );
  });

  test("rejects an object denied by the object controls", () => {
    const db = dbWithPolicy(sqlPolicy((p) => p.controls.objects.tablesDeny.push("users")));
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", def))).toBe("OBJECT_DENIED");
  });

  test("rejects SELECT * when forbidSelectStar is enabled, accepts explicit columns", () => {
    const db = dbWithPolicy(sqlPolicy((p) => (p.controls.fields.forbidSelectStar = true)));
    const star = { kind: "sql-table" as const, schema: "public", table: "users" };
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", star))).toBe("SELECT_STAR_DENIED");
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", def))).toBeNull();
  });

  test("accepts parameterized equality filters and preserves no interpolation", () => {
    const db = dbWithPolicy(sqlPolicy());
    const params = [{ name: "id", type: "number" as const, required: true }];
    const filtered = { ...def, where: { id: ":id" } };
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", filtered, params))).toBeNull();
  });

  test("accepts operator filters with parameter placeholders", () => {
    const db = dbWithPolicy(sqlPolicy());
    const params = [{ name: "term", type: "string" as const, required: true }];
    const filtered = { ...def, filters: [{ column: "name", op: "contains" as const, value: ":term" }] };
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", filtered, params))).toBeNull();
  });

  test("accepts a read-only raw SQL view", () => {
    const db = dbWithPolicy(sqlPolicy());
    const params = [{ name: "term", type: "string" as const, required: true }];
    const raw = { kind: "sql-query" as const, sql: "SELECT id FROM public.users WHERE name ILIKE $1" };
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", raw, params))).toBeNull();
  });

  test("rejects write, multi-statement and locking raw SQL views", () => {
    const db = dbWithPolicy(sqlPolicy());
    const del = { kind: "sql-query" as const, sql: "DELETE FROM public.users" };
    const multi = { kind: "sql-query" as const, sql: "SELECT 1; SELECT 2" };
    const locking = { kind: "sql-query" as const, sql: "SELECT id FROM public.users FOR UPDATE" };
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", del))).toBe("VIEW_INVALID");
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", multi))).toBe("VIEW_INVALID");
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", locking))).toBe("VIEW_INVALID");
  });

  test("rejects raw SQL whose placeholder exceeds declared params", () => {
    const db = dbWithPolicy(sqlPolicy());
    const raw = { kind: "sql-query" as const, sql: "SELECT id FROM public.users WHERE id = $2" };
    const params = [{ name: "id", type: "number" as const }];
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", raw, params))).toBe("VIEW_INVALID");
  });

  test("rejects raw SQL reading a table denied by policy", () => {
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
    const raw = { kind: "sql-query" as const, sql: "SELECT id FROM public.secrets" };
    expect(codeOf(() => validateSqlSavedViewForAgent(db, "a1", "ws-1", raw))).toBe("POLICY_DENIED");
  });
});
