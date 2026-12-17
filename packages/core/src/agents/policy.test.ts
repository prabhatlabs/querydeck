import { describe, expect, test } from "bun:test";
import { DEFAULT_MONGO_POLICY, DEFAULT_SQL_POLICY } from "@querydeck/types";
import { MongoPolicySchema, SqlPolicySchema } from "@querydeck/types/zod";
import { memoryDb, seedWorkspace } from "../testing/db.js";
import { HUMAN_ACTOR } from "./guard.js";
import {
  evalMongoOperation,
  evalSqlOperation,
  getEffectivePermissions,
  isMongoOperationAllowed,
  isSqlOperationAllowed,
  mongoDatabaseListingAllowed,
  setPolicy,
  sqlSchemaListingAllowed,
} from "./policy.js";

const denySql = { read: false, insert: false, update: false, delete: false, ddl: false };
const allowSql = { read: true, insert: true, update: true, delete: true, ddl: true };
const allowMongo = { find: true, aggregate: true, insert: true, update: true, delete: true };
const denyMongo = { find: false, aggregate: false, insert: false, update: false, delete: false };

function sqlPolicy(scopes: Array<Record<string, unknown>>, operations = DEFAULT_SQL_POLICY.operations) {
  return { operations, limits: DEFAULT_SQL_POLICY.limits, scopes } as never;
}

function mongoPolicy(scopes: Array<Record<string, unknown>>, operations = DEFAULT_MONGO_POLICY.operations) {
  return { operations, limits: DEFAULT_MONGO_POLICY.limits, scopes } as never;
}

describe("SQL policy evaluation", () => {
  test("default policy allows reads and denies writes", () => {
    expect(evalSqlOperation(DEFAULT_SQL_POLICY, "read").allowed).toBe(true);
    expect(evalSqlOperation(DEFAULT_SQL_POLICY, "insert").allowed).toBe(false);
    expect(evalSqlOperation(DEFAULT_SQL_POLICY, "ddl").allowed).toBe(false);
  });

  test("qualified table deny applies to qualified references", () => {
    const p = sqlPolicy([{ scope: "table", schema: "public", table: "secrets", operations: denySql }]);
    expect(evalSqlOperation(p, "read", { schema: "public", table: "secrets" }).allowed).toBe(false);
  });

  test("REGRESSION: qualified table deny also applies to unqualified references", () => {
    const p = sqlPolicy([{ scope: "table", schema: "public", table: "secrets", operations: denySql }]);
    expect(evalSqlOperation(p, "read", { table: "secrets" }).allowed).toBe(false);
  });

  test("unqualified reference is denied if any matching rule denies (fail closed)", () => {
    const p = sqlPolicy([
      { scope: "table", schema: "public", table: "secrets", operations: allowSql },
      { scope: "table", schema: "private", table: "secrets", operations: denySql },
    ]);
    expect(evalSqlOperation(p, "read", { table: "secrets" }).allowed).toBe(false);
  });

  test("more specific table allow beats schema deny", () => {
    const p = sqlPolicy([
      { scope: "schema", schema: "public", operations: denySql },
      { scope: "table", schema: "public", table: "users", operations: { ...denySql, read: true } },
    ]);
    expect(evalSqlOperation(p, "read", { schema: "public", table: "users" }).allowed).toBe(true);
    expect(evalSqlOperation(p, "read", { schema: "public", table: "other" }).allowed).toBe(false);
  });

  test("a scopes[] workspace entry overrides the top-level operations", () => {
    const p = sqlPolicy([{ scope: "workspace", operations: denySql }], allowSql);
    expect(evalSqlOperation(p, "delete", { table: "anything" }).allowed).toBe(false);
  });
});

describe("Mongo policy evaluation", () => {
  test("default policy allows find and denies writes", () => {
    expect(evalMongoOperation(DEFAULT_MONGO_POLICY, "find").allowed).toBe(true);
    expect(evalMongoOperation(DEFAULT_MONGO_POLICY, "insert").allowed).toBe(false);
  });

  test("collection deny applies to db-qualified and unqualified references", () => {
    const p = mongoPolicy([{ scope: "collection", db: "shop", collection: "secrets", operations: denyMongo }]);
    expect(evalMongoOperation(p, "find", { db: "shop", collection: "secrets" }).allowed).toBe(false);
    expect(evalMongoOperation(p, "find", { collection: "secrets" }).allowed).toBe(false);
  });

  test("db scope applies to collections without a specific rule", () => {
    const p = mongoPolicy([{ scope: "db", db: "shop", operations: { ...denyMongo, find: true } }]);
    expect(evalMongoOperation(p, "find", { db: "shop", collection: "anything" }).allowed).toBe(true);
    expect(evalMongoOperation(p, "insert", { db: "shop", collection: "anything" }).allowed).toBe(false);
  });
});

describe("non-throwing listing checks", () => {
  test("humans are always allowed; agents follow stored policy", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES (?, ?, ?)`).run("a1", "a1", "hash");
    db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES (?, ?)`).run("a1", ws);
    setPolicy(db, "a1", ws, sqlPolicy([{ scope: "table", schema: "public", table: "secrets", operations: denySql }]));
    const agent = { type: "agent" as const, id: "a1" };

    expect(isSqlOperationAllowed(db, agent, ws, "read", { table: "secrets" })).toBe(false);
    expect(isSqlOperationAllowed(db, HUMAN_ACTOR, ws, "read", { table: "secrets" })).toBe(true);
    expect(isSqlOperationAllowed(db, agent, ws, "read", { schema: "public", table: "users" })).toBe(true);
  });

  test("listing checks also enforce object allow/deny and system catalogs", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES (?, ?, ?)`).run("a4", "a4", "hash4");
    db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES (?, ?)`).run("a4", ws);
    const policy = structuredClone(DEFAULT_SQL_POLICY);
    policy.controls.objects.tablesAllow = ["public.plans"];
    policy.controls.objects.schemasAllow = ["public"];
    setPolicy(db, "a4", ws, policy);
    const agent = { type: "agent" as const, id: "a4" };

    expect(isSqlOperationAllowed(db, agent, ws, "read", { schema: "public", table: "plans" })).toBe(true);
    // Unqualified scope cannot be verified against a schema allowlist.
    expect(isSqlOperationAllowed(db, agent, ws, "read", { table: "plans" })).toBe(false);
    expect(isSqlOperationAllowed(db, agent, ws, "read", { schema: "public", table: "users" })).toBe(false);
    expect(isSqlOperationAllowed(db, agent, ws, "read", { schema: "private", table: "plans" })).toBe(false);
    expect(isSqlOperationAllowed(db, agent, ws, "read", { schema: "pg_toast" })).toBe(false);
    // Unqualified catalog reference: no schema, but systemDeny must still apply.
    expect(isSqlOperationAllowed(db, agent, ws, "read", { table: "pg_tables" })).toBe(false);
    expect(isSqlOperationAllowed(db, agent, ws, "read", { table: "pg_class" })).toBe(false);
  });

  test("mongo listing check follows policy", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db, "m1", "mongodb");
    db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES (?, ?, ?)`).run("a2", "a2", "hash2");
    db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES (?, ?)`).run("a2", ws);
    setPolicy(
      db,
      "a2",
      ws,
      mongoPolicy([{ scope: "collection", db: "shop", collection: "secrets", operations: denyMongo }]),
    );
    const agent = { type: "agent" as const, id: "a2" };

    expect(isMongoOperationAllowed(db, agent, ws, "find", { db: "shop", collection: "secrets" })).toBe(false);
    expect(isMongoOperationAllowed(db, agent, ws, "find", { db: "shop", collection: "orders" })).toBe(true);
  });

  test("an unbound workspace is never visible to an agent", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db, "m3");
    const other = seedWorkspace(db, "m4");
    db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES (?, ?, ?)`).run("a5", "a5", "hash5");
    // The agent is bound to m4 only — m3 must stay invisible.
    db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES (?, ?)`).run("a5", other);
    setPolicy(db, "a5", ws, sqlPolicy([]));
    const agent = { type: "agent" as const, id: "a5" };

    expect(isSqlOperationAllowed(db, agent, ws, "read", { schema: "public", table: "users" })).toBe(false);
  });

  test("removing the binding blocks access immediately even though the policy allows it", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db, "m5");
    db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES (?, ?, ?)`).run("a6", "a6", "hash6");
    db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES (?, ?)`).run("a6", ws);
    setPolicy(db, "a6", ws, sqlPolicy([]));
    const agent = { type: "agent" as const, id: "a6" };

    expect(isSqlOperationAllowed(db, agent, ws, "read", { schema: "public", table: "users" })).toBe(true);
    db.prepare(`DELETE FROM agent_workspaces WHERE agent_id = ? AND workspace_id = ?`).run("a6", ws);
    expect(isSqlOperationAllowed(db, agent, ws, "read", { schema: "public", table: "users" })).toBe(false);
  });

  test("mongo listing checks also enforce object allow/deny", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db, "m2", "mongodb");
    db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES (?, ?, ?)`).run("a5", "a5", "hash5");
    db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES (?, ?)`).run("a5", ws);
    const policy = structuredClone(DEFAULT_MONGO_POLICY);
    policy.controls.objects.databasesAllow = ["shop"];
    policy.controls.objects.tablesAllow = ["shop.orders"];
    setPolicy(db, "a5", ws, policy);
    const agent = { type: "agent" as const, id: "a5" };

    expect(isMongoOperationAllowed(db, agent, ws, "find", { db: "shop", collection: "orders" })).toBe(true);
    expect(isMongoOperationAllowed(db, agent, ws, "find", { db: "shop", collection: "secrets" })).toBe(false);
    expect(isMongoOperationAllowed(db, agent, ws, "find", { db: "other", collection: "orders" })).toBe(false);
    expect(isMongoOperationAllowed(db, agent, ws, "find", { db: "admin" })).toBe(false);
  });

  test("schema/db listing visibility follows contained table/collection scopes", () => {
    const sqlPolicyDenyDefault = {
      ...structuredClone(DEFAULT_SQL_POLICY),
      operations: denySql,
      scopes: [
        { scope: "workspace", operations: denySql },
        { scope: "table", schema: "public", table: "plans", operations: { ...denySql, read: true } },
      ],
    } as never;
    expect(sqlSchemaListingAllowed(sqlPolicyDenyDefault, "public")).toBe(true);
    expect(sqlSchemaListingAllowed(sqlPolicyDenyDefault, "private")).toBe(false);
    expect(sqlSchemaListingAllowed(sqlPolicyDenyDefault, "pg_toast")).toBe(false);

    const mongoPolicyDenyDefault = {
      ...structuredClone(DEFAULT_MONGO_POLICY),
      operations: denyMongo,
      scopes: [
        { scope: "workspace", operations: denyMongo },
        { scope: "collection", db: "shop", collection: "orders", operations: { ...denyMongo, find: true } },
      ],
    } as never;
    expect(mongoDatabaseListingAllowed(mongoPolicyDenyDefault, "shop")).toBe(true);
    expect(mongoDatabaseListingAllowed(mongoPolicyDenyDefault, "other")).toBe(false);
    expect(mongoDatabaseListingAllowed(mongoPolicyDenyDefault, "admin")).toBe(false);
  });
});

describe("effective permissions", () => {
  test("exposes the validated policy and the raw stored policy separately", () => {
    const db = memoryDb();
    const ws = seedWorkspace(db);
    db.prepare(`INSERT INTO agents (id, name, token_hash) VALUES (?, ?, ?)`).run("a3", "a3", "hash3");
    db.prepare(`INSERT INTO agent_workspaces (agent_id, workspace_id) VALUES (?, ?)`).run("a3", ws);

    const before = getEffectivePermissions(db, "a3")!;
    expect(before.workspaces[0]!.policy).not.toBeNull();
    expect(before.workspaces[0]!.storedPolicy).toBeNull();

    setPolicy(db, "a3", ws, sqlPolicy([{ scope: "table", schema: "public", table: "secrets", operations: denySql }]));
    const after = getEffectivePermissions(db, "a3")!;
    expect(after.workspaces[0]!.policy).not.toBeNull();
    expect(after.workspaces[0]!.storedPolicy).not.toBeNull();
  });
});

describe("policy schema validation", () => {
  test("workspace scope must not carry schema/table", () => {
    const bad = {
      operations: allowSql,
      limits: DEFAULT_SQL_POLICY.limits,
      scopes: [{ scope: "workspace", schema: "public", operations: allowSql }],
    };
    expect(SqlPolicySchema.safeParse(bad).success).toBe(false);
  });

  test("schema/table scopes require their identifier", () => {
    expect(
      SqlPolicySchema.safeParse({
        operations: allowSql,
        limits: DEFAULT_SQL_POLICY.limits,
        scopes: [{ scope: "table", operations: allowSql }],
      }).success,
    ).toBe(false);
    expect(
      MongoPolicySchema.safeParse({
        operations: allowMongo,
        limits: DEFAULT_MONGO_POLICY.limits,
        scopes: [{ scope: "collection", operations: allowMongo }],
      }).success,
    ).toBe(false);
  });
});
