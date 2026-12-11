import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "@querydeck/core";
import { SqlEditColumnSchema } from "@querydeck/types/zod";
import { buildEditColumnStatements } from "./service.js";

const target = { workspace: "workspace-id", schema: "public", table: "users", from: "age" };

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
