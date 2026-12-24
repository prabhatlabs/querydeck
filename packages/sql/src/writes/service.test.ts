import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "@querydeck/core";
import { DEFAULT_SQL_POLICY } from "@querydeck/types";
import {
  SqlCreateSchemaSchema,
  SqlCreateTableSchema,
  SqlCreateViewSchema,
  SqlDropTableSchema,
  SqlEditColumnSchema,
} from "@querydeck/types/zod";
import {
  buildAddConstraintStatements,
  buildAddForeignKeyStatements,
  buildCreateIndexStatements,
  buildCreateSchemaStatements,
  buildCreateTableStatements,
  buildCreateViewStatements,
  buildDropColumnStatements,
  buildDropConstraintStatements,
  buildDropIndexStatements,
  buildDropSchemaStatements,
  buildDropTableStatements,
  buildEditColumnStatements,
  buildInsertRecordStatement,
  buildRenameTableStatements,
  buildTruncateTableStatements,
  buildUpdateStatements,
} from "./service.js";

const target = { workspace: "workspace-id", schema: "public", table: "users", from: "age" };

describe("structured insert/update builders", () => {
  test("update preflight uses only WHERE params and starts at $1", () => {
    const built = buildUpdateStatements(
      { schema: "public", table: "users", set: { name: "x" }, where: { id: 7 } },
      structuredClone(DEFAULT_SQL_POLICY),
    );
    expect(built.sql).toContain('"id" = $2');
    expect(built.params).toEqual(["x", 7]);
    expect(built.preflight?.sql).toContain('"id" = $1');
    expect(built.preflight?.sql).not.toContain("$2");
    expect(built.preflight?.params).toEqual([7]);
  });

  test("insert builds ON CONFLICT upsert only when a primary key is supplied", () => {
    const req = { schema: "public", table: "users", record: { id: 1, name: "a" } };
    const plain = buildInsertRecordStatement(req, "all");
    expect(plain.sql).not.toContain("ON CONFLICT");
    const upsert = buildInsertRecordStatement(req, "filtered", ["id"]);
    expect(upsert.sql).toContain('ON CONFLICT ("id") DO UPDATE SET "name" = EXCLUDED."name"');
    expect(upsert.sql).toContain('RETURNING "id", "name"');
    expect(upsert.params).toEqual([1, "a"]);
    expect(() =>
      buildInsertRecordStatement({ schema: "public", table: "nopk", record: { a: 1 } }, "all", []),
    ).toThrow(/primary key/);
  });
});

describe("table creation", () => {
  test("builds CREATE TABLE with quoted identifiers, defaults, and a composite primary key", () => {
    expect(
      buildCreateTableStatements({
        schema: "public",
        table: "users",
        columns: [
          { name: "id", dataType: "uuid", primaryKey: true, nullable: false },
          { name: "name", dataType: "varchar(255)", nullable: false, defaultValue: "'anon'" },
          { name: "age", dataType: "integer" },
          { name: "tenant_id", dataType: "integer", primaryKey: true },
        ],
      }),
    ).toEqual([
      {
        sql: 'CREATE TABLE "public"."users" ("id" uuid NOT NULL, "name" varchar(255) NOT NULL DEFAULT \'anon\', "age" integer, "tenant_id" integer NOT NULL, PRIMARY KEY ("id", "tenant_id"))',
        params: [],
      },
    ]);
  });

  test("rejects empty or duplicate columns", () => {
    for (const columns of [
      [],
      [
        { name: "id", dataType: "integer" },
        { name: "id", dataType: "text" },
      ],
    ]) {
      try {
        buildCreateTableStatements({ schema: "public", table: "users", columns });
        expect.unreachable("expected invalid create-table input to fail");
      } catch (error) {
        expect(error).toBeInstanceOf(QueryDeckError);
        expect((error as QueryDeckError).code).toBe("INVALID_WRITE");
      }
    }
  });

  test("validates create-table requests at the API boundary", () => {
    const base = {
      workspace: "workspace-id",
      schema: "public",
      table: "users",
      columns: [{ name: "id", dataType: "uuid", primaryKey: true }],
    };
    expect(SqlCreateTableSchema.safeParse(base).success).toBe(true);
    expect(SqlCreateTableSchema.safeParse({ ...base, columns: [] }).success).toBe(false);
    expect(
      SqlCreateTableSchema.safeParse({
        ...base,
        columns: [
          { name: "id", dataType: "uuid" },
          { name: "id", dataType: "text" },
        ],
      }).success,
    ).toBe(false);
    expect(
      SqlCreateTableSchema.safeParse({
        ...base,
        table: "users; DROP TABLE x",
      }).success,
    ).toBe(false);
  });
});

describe("table dropping", () => {
  test("builds DROP TABLE and DROP VIEW with quoted identifiers", () => {
    expect(buildDropTableStatements({ schema: "public", table: "users" })).toEqual([
      { sql: 'DROP TABLE "public"."users"', params: [] },
    ]);
    expect(buildDropTableStatements({ schema: "public", table: "active_users", kind: "view" })).toEqual([
      { sql: 'DROP VIEW "public"."active_users"', params: [] },
    ]);
  });

  test("validates drop requests at the API boundary", () => {
    const base = { workspace: "workspace-id", schema: "public", table: "users" };
    expect(SqlDropTableSchema.safeParse(base).success).toBe(true);
    expect(SqlDropTableSchema.safeParse({ ...base, kind: "view" }).success).toBe(true);
    expect(SqlDropTableSchema.safeParse({ ...base, kind: "schema" }).success).toBe(false);
    expect(SqlDropTableSchema.safeParse({ ...base, table: "" }).success).toBe(false);
  });
});

describe("column editing", () => {
  test("builds a rename-only statement", () => {
    expect(buildEditColumnStatements({ ...target, to: "years" })).toEqual([
      {
        sql: 'ALTER TABLE "public"."users" RENAME COLUMN "age" TO "years"',
        params: [],
      },
    ]);
  });

  test("combines alterations before renaming so every column reference stays valid", () => {
    expect(
      buildEditColumnStatements({
        ...target,
        to: "years",
        dataType: "bigint",
        nullable: false,
        defaultValue: "0",
      }),
    ).toEqual([
      {
        sql: 'ALTER TABLE "public"."users" ALTER COLUMN "age" TYPE bigint USING "age"::bigint, ALTER COLUMN "age" SET NOT NULL, ALTER COLUMN "age" SET DEFAULT 0',
        params: [],
      },
      {
        sql: 'ALTER TABLE "public"."users" RENAME COLUMN "age" TO "years"',
        params: [],
      },
    ]);
  });

  test("drops defaults and NOT NULL independently", () => {
    expect(buildEditColumnStatements({ ...target, nullable: true, defaultValue: null })).toEqual([
      {
        sql: 'ALTER TABLE "public"."users" ALTER COLUMN "age" DROP NOT NULL, ALTER COLUMN "age" DROP DEFAULT',
        params: [],
      },
    ]);
  });

  test("rejects requests without a real change", () => {
    for (const input of [target, { ...target, to: target.from }]) {
      try {
        buildEditColumnStatements(input);
        expect.unreachable("expected no-op edit to fail");
      } catch (error) {
        expect(error).toBeInstanceOf(QueryDeckError);
        expect((error as QueryDeckError).code).toBe("INVALID_WRITE");
      }
    }
  });

  test("validates edit requests and default expressions at the API boundary", () => {
    expect(SqlEditColumnSchema.safeParse({ ...target, to: "years", defaultValue: null }).success).toBe(true);
    expect(SqlEditColumnSchema.safeParse(target).success).toBe(false);
    expect(SqlEditColumnSchema.safeParse({ ...target, defaultValue: "now(); DROP TABLE users" }).success).toBe(false);
    expect(SqlEditColumnSchema.safeParse({ ...target, dataType: "text; DROP TABLE users" }).success).toBe(false);
  });
});

describe("DDL builders", () => {
  test("drop column quotes identifiers", () => {
    expect(buildDropColumnStatements({ schema: "public", table: "users", column: "age" })).toEqual([
      { sql: 'ALTER TABLE "public"."users" DROP COLUMN "age"', params: [] },
    ]);
  });

  test("create/drop index builds unique and composite indexes", () => {
    expect(
      buildCreateIndexStatements({
        schema: "public",
        table: "users",
        name: "users_email_idx",
        columns: ["email"],
        unique: true,
      }),
    ).toEqual([
      {
        sql: 'CREATE UNIQUE INDEX "users_email_idx" ON "public"."users" ("email")',
        params: [],
      },
    ]);
    expect(
      buildCreateIndexStatements({
        schema: "public",
        table: "users",
        name: "users_tenant_email_idx",
        columns: ["tenant_id", "email"],
      })[0]!.sql,
    ).toBe('CREATE INDEX "users_tenant_email_idx" ON "public"."users" ("tenant_id", "email")');
    expect(buildDropIndexStatements({ schema: "public", name: "users_email_idx" })).toEqual([
      { sql: 'DROP INDEX "public"."users_email_idx"', params: [] },
    ]);
  });

  test("create index rejects empty or duplicate columns", () => {
    for (const columns of [[], ["email", "email"]]) {
      try {
        buildCreateIndexStatements({ schema: "public", table: "users", name: "idx", columns });
        expect.unreachable("expected invalid index input to fail");
      } catch (error) {
        expect(error).toBeInstanceOf(QueryDeckError);
        expect((error as QueryDeckError).code).toBe("INVALID_WRITE");
      }
    }
  });

  test("truncate, rename, schema and constraint statements", () => {
    expect(buildTruncateTableStatements({ schema: "public", table: "logs" })).toEqual([
      { sql: 'TRUNCATE TABLE "public"."logs"', params: [] },
    ]);
    expect(buildTruncateTableStatements({ schema: "public", table: "logs", restartIdentity: true })[0]!.sql).toBe(
      'TRUNCATE TABLE "public"."logs" RESTART IDENTITY',
    );
    expect(buildRenameTableStatements({ schema: "public", table: "users", newName: "accounts" })).toEqual([
      { sql: 'ALTER TABLE "public"."users" RENAME TO "accounts"', params: [] },
    ]);
    expect(buildCreateSchemaStatements({ schema: "analytics" })).toEqual([
      { sql: 'CREATE SCHEMA "analytics"', params: [] },
    ]);
    expect(buildDropSchemaStatements({ schema: "analytics" })).toEqual([
      { sql: 'DROP SCHEMA "analytics"', params: [] },
    ]);
    expect(
      buildAddForeignKeyStatements({
        schema: "public",
        table: "orders",
        name: "orders_user_fkey",
        column: "user_id",
        refSchema: "public",
        refTable: "users",
        refColumn: "id",
      }),
    ).toEqual([
      {
        sql: 'ALTER TABLE "public"."orders" ADD CONSTRAINT "orders_user_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users" ("id")',
        params: [],
      },
    ]);
    expect(buildDropConstraintStatements({ schema: "public", table: "orders", name: "orders_user_fkey" })).toEqual([
      { sql: 'ALTER TABLE "public"."orders" DROP CONSTRAINT "orders_user_fkey"', params: [] },
    ]);
  });

  test("create view accepts only a single read-only SELECT", () => {
    expect(
      buildCreateViewStatements({ schema: "public", name: "active_users", sql: "SELECT id FROM users WHERE active;" })[0]!
        .sql,
    ).toBe('CREATE VIEW "public"."active_users" AS SELECT id FROM users WHERE active');
    for (const sql of ["DELETE FROM users", "SELECT 1; DROP TABLE users", "SELECT 1; SELECT 2"]) {
      try {
        buildCreateViewStatements({ schema: "public", name: "v", sql });
        expect.unreachable(`expected view definition to be rejected: ${sql}`);
      } catch (error) {
        expect(error).toBeInstanceOf(QueryDeckError);
        expect((error as QueryDeckError).code).toBe("INVALID_WRITE");
      }
    }
  });

  test("add constraint builds primary key, unique and check clauses", () => {
    expect(
      buildAddConstraintStatements({
        schema: "public",
        table: "orders",
        name: "orders_pkey",
        kind: "primary_key",
        columns: ["tenant_id", "id"],
      }),
    ).toEqual([
      {
        sql: 'ALTER TABLE "public"."orders" ADD CONSTRAINT "orders_pkey" PRIMARY KEY ("tenant_id", "id")',
        params: [],
      },
    ]);
    expect(
      buildAddConstraintStatements({
        schema: "public",
        table: "orders",
        name: "orders_email_key",
        kind: "unique",
        columns: ["email"],
      })[0]!.sql,
    ).toBe('ALTER TABLE "public"."orders" ADD CONSTRAINT "orders_email_key" UNIQUE ("email")');
    expect(
      buildAddConstraintStatements({
        schema: "public",
        table: "orders",
        name: "orders_total_check",
        kind: "check",
        expression: "total >= 0",
      })[0]!.sql,
    ).toBe('ALTER TABLE "public"."orders" ADD CONSTRAINT "orders_total_check" CHECK (total >= 0)');
  });

  test("add constraint rejects empty or duplicate columns and empty checks", () => {
    for (const req of [
      { schema: "public", table: "t", name: "c", kind: "unique" as const, columns: [] },
      { schema: "public", table: "t", name: "c", kind: "primary_key" as const, columns: ["a", "a"] },
      { schema: "public", table: "t", name: "c", kind: "check" as const, expression: "   " },
    ]) {
      try {
        buildAddConstraintStatements(req);
        expect.unreachable("expected invalid constraint input to fail");
      } catch (error) {
        expect(error).toBeInstanceOf(QueryDeckError);
        expect((error as QueryDeckError).code).toBe("INVALID_WRITE");
      }
    }
  });

  test("validates DDL requests at the API boundary", () => {
    expect(SqlCreateSchemaSchema.safeParse({ workspace: "w", schema: "analytics" }).success).toBe(true);
    expect(SqlCreateSchemaSchema.safeParse({ workspace: "w", schema: "bad-name" }).success).toBe(false);
    expect(
      SqlCreateViewSchema.safeParse({ workspace: "w", schema: "public", name: "v", sql: "SELECT 1" }).success,
    ).toBe(true);
    expect(
      SqlCreateViewSchema.safeParse({ workspace: "w", schema: "public", name: "v; drop", sql: "SELECT 1" }).success,
    ).toBe(false);
  });
});
