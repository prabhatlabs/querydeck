import { describe, expect, test } from "bun:test";
import type { SqlForeignKeyRef } from "@querydeck/types";
import { fkFiltersForRow, fkGroupsForColumn, fkTarget, foreignKeyColumns } from "./fkNav";

const fks: SqlForeignKeyRef[] = [
  {
    constraint_name: "orders_user_fk",
    column_name: "user_id",
    referenced_schema: "public",
    referenced_table: "users",
    referenced_column: "id",
  },
  {
    constraint_name: "orders_tenant_fk",
    column_name: "tenant_id",
    referenced_schema: "public",
    referenced_table: "tenants",
    referenced_column: "id",
  },
  {
    constraint_name: "orders_tenant_fk",
    column_name: "region_id",
    referenced_schema: "public",
    referenced_table: "tenants",
    referenced_column: "region_id",
  },
];

describe("fkGroupsForColumn", () => {
  test("groups composite FK rows under one constraint", () => {
    const groups = fkGroupsForColumn(fks, "region_id");
    expect(groups).toHaveLength(1);
    expect(groups[0]!.constraintName).toBe("orders_tenant_fk");
    expect(groups[0]!.columns.map((c) => c.column_name)).toEqual(["tenant_id", "region_id"]);
  });

  test("returns nothing for non-FK columns or missing describe", () => {
    expect(fkGroupsForColumn(fks, "amount")).toEqual([]);
    expect(fkGroupsForColumn(undefined, "user_id")).toEqual([]);
  });
});

describe("fkFiltersForRow", () => {
  test("builds equals filters for every part of the key", () => {
    const group = fkGroupsForColumn(fks, "tenant_id")[0]!;
    const filters = fkFiltersForRow(group, { tenant_id: 7, region_id: "eu" });
    expect(filters).toEqual([
      { column: "id", operator: "equals", value: "7" },
      { column: "region_id", operator: "equals", value: "eu" },
    ]);
  });

  test("a NULL composite part means there is nothing to open", () => {
    const group = fkGroupsForColumn(fks, "tenant_id")[0]!;
    expect(fkFiltersForRow(group, { tenant_id: 7, region_id: null })).toBeNull();
    expect(fkFiltersForRow(group, {})).toBeNull();
  });

  test("object values are stringified for the text filter", () => {
    const group = fkGroupsForColumn(fks, "user_id")[0]!;
    const filters = fkFiltersForRow(group, { user_id: { id: 1 } });
    expect(filters).toEqual([{ column: "id", operator: "equals", value: '{"id":1}' }]);
  });
});

describe("foreignKeyColumns and fkTarget", () => {
  test("lists FK source columns", () => {
    expect([...foreignKeyColumns(fks)]).toEqual(["user_id", "tenant_id", "region_id"]);
    expect([...foreignKeyColumns(undefined)]).toEqual([]);
  });

  test("target comes from the group's first row", () => {
    const group = fkGroupsForColumn(fks, "region_id")[0]!;
    expect(fkTarget(group)).toEqual({ schema: "public", table: "tenants" });
  });
});
