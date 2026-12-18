import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "@querydeck/core";
import { SqlCreateTableSchema, SqlDropTableSchema, SqlEditColumnSchema } from "@querydeck/types/zod";
import { buildCreateTableStatements, buildDropTableStatements, buildEditColumnStatements } from "./service.js";

const target = { workspace: "workspace-id", schema: "public", table: "users", from: "age" };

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
