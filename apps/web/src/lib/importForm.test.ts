import { describe, expect, test } from "bun:test";
import type { DescribeTable } from "@querydeck/types";
import {
  buildMongoImportInput,
  buildSqlImportInput,
  conflictOption,
  importTargetSummary,
  splitImportColumns,
  validateMongoImportForm,
  validateSqlImportForm,
} from "./importForm";

describe("splitImportColumns", () => {
  test("splits, trims and drops empty items", () => {
    expect(splitImportColumns(" id, email , ")).toEqual(["id", "email"]);
    expect(splitImportColumns("")).toBeUndefined();
    expect(splitImportColumns(" , , ")).toBeUndefined();
  });
});

describe("conflictOption", () => {
  test("returns the matching option and falls back to error", () => {
    expect(conflictOption("upsert").label).toBe("Upsert");
    expect(conflictOption("skip").value).toBe("skip");
    expect(conflictOption("bogus" as never).value).toBe("error");
  });
});

describe("buildSqlImportInput", () => {
  const base = {
    workspaceId: "w",
    schema: "public",
    table: "users",
    format: "csv" as const,
    conflict: "error" as const,
    conflictColumns: "",
    columns: "id,email",
    header: true,
    emptyAsNull: true,
    data: "id,email\n1,a@x\n",
  };

  test("drops column mapping when CSV headers are present", () => {
    expect(buildSqlImportInput(base)).toEqual({
      workspace: "w",
      schema: "public",
      table: "users",
      format: "csv",
      conflict: "error",
      conflictColumns: undefined,
      columns: undefined,
      header: true,
      emptyAsNull: true,
      data: base.data,
    });
  });

  test("passes column mapping for headerless CSV and keeps CSV flags", () => {
    const input = buildSqlImportInput({ ...base, header: false, emptyAsNull: false });
    expect(input.columns).toEqual(["id", "email"]);
    expect(input.header).toBe(false);
    expect(input.emptyAsNull).toBe(false);
  });

  test("passes JSON columns and upsert conflict columns", () => {
    const input = buildSqlImportInput({
      ...base,
      format: "json",
      conflict: "upsert",
      conflictColumns: "email, tenant_id",
      columns: "tenant_id, email",
      header: true,
      emptyAsNull: true,
      data: "[]",
    });
    expect(input).toMatchObject({
      format: "json",
      conflict: "upsert",
      conflictColumns: ["email", "tenant_id"],
      columns: ["tenant_id", "email"],
      header: undefined,
      emptyAsNull: undefined,
    });
  });

  test("ignores conflict columns unless upsert is selected", () => {
    expect(buildSqlImportInput({ ...base, conflict: "skip", conflictColumns: "id" }).conflictColumns).toBeUndefined();
  });
});

describe("validateSqlImportForm", () => {
  test("requires non-blank data", () => {
    expect(validateSqlImportForm({ data: "" })).not.toBeNull();
    expect(validateSqlImportForm({ data: "   \n" })).not.toBeNull();
    expect(validateSqlImportForm({ data: "id\n1\n" })).toBeNull();
  });
});

describe("buildMongoImportInput", () => {
  const base = {
    workspaceId: "w",
    db: "app",
    collection: "orders",
    format: "csv" as const,
    conflict: "skip" as const,
    columns: "name,age",
    header: false,
    emptyAsNull: true,
    inferTypes: true,
    data: "Ada,36\n",
  };

  test("passes CSV options and headerless column list", () => {
    expect(buildMongoImportInput(base)).toEqual({
      workspace: "w",
      db: "app",
      collection: "orders",
      format: "csv",
      conflict: "skip",
      columns: ["name", "age"],
      header: false,
      emptyAsNull: true,
      inferTypes: true,
      data: base.data,
    });
  });

  test("drops CSV-only options for JSON formats", () => {
    const input = buildMongoImportInput({ ...base, format: "ndjson", header: true, data: '{"a":1}\n' });
    expect(input).toMatchObject({
      format: "ndjson",
      columns: undefined,
      header: undefined,
      emptyAsNull: undefined,
      inferTypes: undefined,
    });
  });
});

describe("validateMongoImportForm", () => {
  test("requires data and columns for headerless CSV", () => {
    const base = { format: "csv" as const, header: false, columns: "", data: "Ada,36\n" };
    expect(validateMongoImportForm({ ...base, data: " " })).not.toBeNull();
    expect(validateMongoImportForm(base)).not.toBeNull();
    expect(validateMongoImportForm({ ...base, columns: "name,age" })).toBeNull();
    expect(validateMongoImportForm({ ...base, header: true })).toBeNull();
    expect(validateMongoImportForm({ ...base, format: "json" })).toBeNull();
  });
});

describe("importTargetSummary", () => {
  test("extracts columns and the primary key from describe output", () => {
    const described = {
      columns: [
        { column_name: "tenant_id", data_type: "uuid" },
        { column_name: "id", data_type: "bigint" },
        { column_name: "name", data_type: "text" },
      ],
      constraints: [
        { constraint_name: "pk", constraint_type: "PRIMARY KEY", column_name: "tenant_id" },
        { constraint_name: "pk", constraint_type: "PRIMARY KEY", column_name: "id" },
        { constraint_name: "uq", constraint_type: "UNIQUE", column_name: "name" },
      ],
    } as unknown as Pick<DescribeTable, "columns" | "constraints">;
    expect(importTargetSummary(described)).toEqual({
      columns: ["tenant_id", "id", "name"],
      primaryKey: ["tenant_id", "id"],
    });
  });
});
