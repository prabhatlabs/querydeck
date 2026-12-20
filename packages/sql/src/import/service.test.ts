import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "@querydeck/core";
import { SqlImportQuerySchema } from "@querydeck/types/zod";
import {
  buildSqlImportStatements,
  parseSqlImportRows,
  resolveSqlConflictColumns,
  summarizeSqlImportResults,
  type SqlImportTargetMeta,
} from "./service.js";

const meta: SqlImportTargetMeta = {
  columns: ["id", "email", "name", "active"],
  primaryKey: ["id"],
  uniqueSets: [["id"], ["email"]],
};

const compositeMeta: SqlImportTargetMeta = {
  columns: ["tenant_id", "id", "email"],
  primaryKey: ["tenant_id", "id"],
  uniqueSets: [
    ["tenant_id", "id"],
    ["email"],
  ],
};

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof QueryDeckError ? error.code : "OTHER";
  }
  return "NONE";
}

describe("parseSqlImportRows", () => {
  test("maps CSV headers to columns and converts empty cells to NULL", () => {
    const parsed = parseSqlImportRows(
      { format: "csv", data: 'id,email,name\n1,a@x.test,Ada\n2,b@x.test,\n', header: true, emptyAsNull: true },
      meta,
    );
    expect(parsed.columns).toEqual(["id", "email", "name"]);
    expect(parsed.rows).toEqual([
      ["1", "a@x.test", "Ada"],
      ["2", "b@x.test", null],
    ]);
  });

  test("keeps empty strings when emptyAsNull is false and handles quoted values", () => {
    const parsed = parseSqlImportRows(
      {
        format: "csv",
        data: 'id,name\n1,"Ada, Lovelace"\n2,\n',
        header: true,
        emptyAsNull: false,
      },
      meta,
    );
    expect(parsed.rows).toEqual([
      ["1", "Ada, Lovelace"],
      ["2", ""],
    ]);
  });

  test("maps headerless CSV positionally to the table columns or explicit columns", () => {
    const positional = parseSqlImportRows(
      { format: "csv", data: "1,a@x.test,Ada\n2,b@x.test,Ben\n", header: false },
      meta,
    );
    expect(positional.columns).toEqual(["id", "email", "name"]);
    expect(positional.rows).toHaveLength(2);

    const explicit = parseSqlImportRows(
      { format: "csv", data: "a@x.test,Ada\n", header: false, columns: ["email", "name"] },
      meta,
    );
    expect(explicit.columns).toEqual(["email", "name"]);
    expect(explicit.rows).toEqual([["a@x.test", "Ada"]]);
  });

  test("rejects unknown/duplicate headers and ragged rows", () => {
    expect(
      codeOf(() =>
        parseSqlImportRows({ format: "csv", data: "id,bogus\n1,x\n", header: true }, meta),
      ),
    ).toBe("INVALID_IMPORT");
    expect(
      codeOf(() =>
        parseSqlImportRows({ format: "csv", data: "id,id\n1,2\n", header: true }, meta),
      ),
    ).toBe("INVALID_IMPORT");
    expect(
      codeOf(() =>
        parseSqlImportRows({ format: "csv", data: "id,email\n1\n", header: true }, meta),
      ),
    ).toBe("INVALID_IMPORT");
    expect(
      codeOf(() => parseSqlImportRows({ format: "csv", data: "id,email\n", header: true }, meta)),
    ).toBe("INVALID_IMPORT");
  });

  test("parses JSON object arrays with a union of columns and NULL for missing keys", () => {
    const parsed = parseSqlImportRows(
      {
        format: "json",
        data: JSON.stringify([
          { id: 1, email: "a@x.test" },
          { id: 2, name: "Ben", active: true },
        ]),
      },
      meta,
    );
    expect(parsed.columns).toEqual(["id", "email", "name", "active"]);
    expect(parsed.rows).toEqual([
      [1, "a@x.test", null, null],
      [2, null, "Ben", true],
    ]);
  });

  test("rejects malformed JSON imports", () => {
    expect(codeOf(() => parseSqlImportRows({ format: "json", data: "{}" }, meta))).toBe("INVALID_IMPORT");
    expect(codeOf(() => parseSqlImportRows({ format: "json", data: "[]" }, meta))).toBe("INVALID_IMPORT");
    expect(codeOf(() => parseSqlImportRows({ format: "json", data: "[null]" }, meta))).toBe("INVALID_IMPORT");
    expect(codeOf(() => parseSqlImportRows({ format: "json", data: "[{}]" }, meta))).toBe("INVALID_IMPORT");
    expect(
      codeOf(() => parseSqlImportRows({ format: "json", data: '[{"id":1,"bogus":2}]' }, meta)),
    ).toBe("INVALID_IMPORT");
    expect(
      codeOf(() =>
        parseSqlImportRows({ format: "json", data: '[{"id":1,"name":"x"}]', columns: ["id"] }, meta),
      ),
    ).toBe("INVALID_IMPORT");
    expect(codeOf(() => parseSqlImportRows({ format: "json", data: "[{" }, meta))).toBe("INVALID_IMPORT");
  });
});

describe("resolveSqlConflictColumns", () => {
  test("defaults to the primary key for upsert", () => {
    expect(resolveSqlConflictColumns({ conflict: "upsert" }, meta, "public", "users")).toEqual(["id"]);
    expect(
      resolveSqlConflictColumns({ conflict: "upsert" }, compositeMeta, "public", "members"),
    ).toEqual(["tenant_id", "id"]);
  });

  test("accepts explicit columns matching a unique constraint or PK in any order", () => {
    expect(
      resolveSqlConflictColumns({ conflict: "upsert", conflictColumns: ["email"] }, meta, "public", "users"),
    ).toEqual(["email"]);
    expect(
      resolveSqlConflictColumns(
        { conflict: "upsert", conflictColumns: ["id", "tenant_id"] },
        compositeMeta,
        "public",
        "members",
      ),
    ).toEqual(["id", "tenant_id"]);
  });

  test("rejects missing, unknown or non-unique conflict targets", () => {
    const noPk: SqlImportTargetMeta = { columns: ["email"], primaryKey: [], uniqueSets: [] };
    expect(codeOf(() => resolveSqlConflictColumns({ conflict: "upsert" }, noPk, "public", "t"))).toBe(
      "INVALID_IMPORT",
    );
    expect(
      codeOf(() =>
        resolveSqlConflictColumns({ conflict: "upsert", conflictColumns: ["name"] }, meta, "public", "users"),
      ),
    ).toBe("INVALID_IMPORT");
    expect(
      codeOf(() =>
        resolveSqlConflictColumns({ conflict: "upsert", conflictColumns: ["bogus"] }, meta, "public", "users"),
      ),
    ).toBe("INVALID_IMPORT");
    // skip/error do not need a conflict target
    expect(resolveSqlConflictColumns({ conflict: "skip" }, noPk, "public", "t")).toEqual([]);
    expect(resolveSqlConflictColumns({ conflict: "error" }, noPk, "public", "t")).toEqual([]);
  });
});

describe("buildSqlImportStatements", () => {
  const base = {
    schema: "public",
    table: "users",
    columns: ["id", "email", "name"],
  };

  test("builds batched parameterized multi-row inserts for error mode", () => {
    const statements = buildSqlImportStatements({
      ...base,
      rows: [
        [1, "a@x", "Ada"],
        [2, "b@x", "Ben"],
        [3, "c@x", "Cy"],
      ],
      conflict: "error",
      maxRowsPerBatch: 2,
    });
    expect(statements).toEqual([
      {
        sql: 'INSERT INTO "public"."users" ("id", "email", "name") VALUES ($1, $2, $3), ($4, $5, $6)',
        params: [1, "a@x", "Ada", 2, "b@x", "Ben"],
      },
      {
        sql: 'INSERT INTO "public"."users" ("id", "email", "name") VALUES ($1, $2, $3)',
        params: [3, "c@x", "Cy"],
      },
    ]);
  });

  test("adds ON CONFLICT DO NOTHING RETURNING for skip mode", () => {
    const statements = buildSqlImportStatements({
      ...base,
      rows: [[1, "a@x", "Ada"]],
      conflict: "skip",
    });
    expect(statements[0]!.sql).toBe(
      'INSERT INTO "public"."users" ("id", "email", "name") VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING 1',
    );
  });

  test("adds ON CONFLICT (...) DO UPDATE SET for upsert mode excluding key columns", () => {
    const statements = buildSqlImportStatements({
      ...base,
      rows: [[1, "a@x", "Ada"]],
      conflict: "upsert",
      conflictColumns: ["id"],
    });
    expect(statements[0]!.sql).toBe(
      'INSERT INTO "public"."users" ("id", "email", "name") VALUES ($1, $2, $3) ' +
        'ON CONFLICT ("id") DO UPDATE SET "email" = EXCLUDED."email", "name" = EXCLUDED."name" ' +
        "RETURNING (xmax = 0) AS _qd_inserted",
    );
  });

  test("handles tables whose only columns are the conflict key", () => {
    const statements = buildSqlImportStatements({
      schema: "public",
      table: "tags",
      columns: ["tag"],
      rows: [["a"]],
      conflict: "upsert",
      conflictColumns: ["tag"],
    });
    expect(statements[0]!.sql).toContain('ON CONFLICT ("tag") DO UPDATE SET "tag" = EXCLUDED."tag"');
  });

  test("validates column count and conflict columns", () => {
    expect(
      codeOf(() => buildSqlImportStatements({ ...base, rows: [[1]], conflict: "error" })),
    ).toBe("INVALID_IMPORT");
    expect(
      codeOf(() => buildSqlImportStatements({ ...base, rows: [[1, "a", "b"]], conflict: "upsert" })),
    ).toBe("INVALID_IMPORT");
    expect(
      codeOf(() => buildSqlImportStatements({ ...base, rows: [], conflict: "error" })),
    ).toBe("INVALID_IMPORT");
  });

  test("splits batches so the parameter limit is never exceeded", () => {
    const statements = buildSqlImportStatements({
      ...base,
      rows: [
        [1, "a", "x"],
        [2, "b", "y"],
        [3, "c", "z"],
      ],
      conflict: "error",
      maxParams: 6,
    });
    expect(statements).toHaveLength(2);
    expect(statements[0]!.params).toHaveLength(6);
    expect(statements[1]!.params).toHaveLength(3);
  });
});

describe("summarizeSqlImportResults", () => {
  test("counts error and skip modes", () => {
    expect(summarizeSqlImportResults("error", 3, [])).toEqual({ inserted: 3, updated: 0, skipped: 0 });
    expect(
      summarizeSqlImportResults("skip", 3, [[{ "1": 1 }], [{ "1": 1 }]]),
    ).toEqual({ inserted: 2, updated: 0, skipped: 1 });
  });

  test("splits inserted and updated rows for upsert via xmax", () => {
    expect(
      summarizeSqlImportResults("upsert", 3, [
        [{ _qd_inserted: true }, { _qd_inserted: false }],
        [{ _qd_inserted: "t" }, { _qd_inserted: "f" }],
      ]),
    ).toEqual({ inserted: 2, updated: 2, skipped: 0 });
  });
});

describe("SqlImportQuerySchema", () => {
  const base = { workspace: "w", schema: "public", table: "users" };

  test("applies defaults and parses JSON array params", () => {
    const parsed = SqlImportQuerySchema.parse({
      ...base,
      format: "json",
      conflict: "upsert",
      conflictColumns: '["id","email"]',
      columns: '["id"]',
      header: "false",
      emptyAsNull: "false",
    });
    expect(parsed).toEqual({
      ...base,
      format: "json",
      conflict: "upsert",
      conflictColumns: ["id", "email"],
      columns: ["id"],
      header: false,
      emptyAsNull: false,
    });
    expect(SqlImportQuerySchema.parse(base)).toMatchObject({
      format: "csv",
      conflict: "error",
      header: true,
      emptyAsNull: true,
    });
  });

  test("rejects invalid formats, conflict modes and array params", () => {
    expect(SqlImportQuerySchema.safeParse({ ...base, conflict: "replace" }).success).toBe(false);
    expect(SqlImportQuerySchema.safeParse({ ...base, format: "ndjson" }).success).toBe(false);
    expect(SqlImportQuerySchema.safeParse({ ...base, columns: "not-json" }).success).toBe(false);
    expect(SqlImportQuerySchema.safeParse({ ...base, conflictColumns: "[]" }).success).toBe(false);
  });
});
