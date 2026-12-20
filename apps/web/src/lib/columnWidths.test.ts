import { describe, expect, test } from "bun:test";
import {
  DEFAULT_COLUMN_WIDTH,
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  clampColumnWidth,
  columnWidthsKey,
  parseColumnWidths,
  serializeColumnWidths,
  withColumnWidth,
} from "./columnWidths";

describe("column widths", () => {
  test("clamps to the usable range and rounds", () => {
    expect(clampColumnWidth(10)).toBe(MIN_COLUMN_WIDTH);
    expect(clampColumnWidth(10_000)).toBe(MAX_COLUMN_WIDTH);
    expect(clampColumnWidth(199.6)).toBe(200);
    expect(clampColumnWidth(Number.NaN)).toBe(DEFAULT_COLUMN_WIDTH);
  });

  test("parses stored widths, dropping malformed entries", () => {
    expect(parseColumnWidths(null)).toEqual({});
    expect(parseColumnWidths("not json")).toEqual({});
    expect(parseColumnWidths("[1,2]")).toEqual({});
    expect(parseColumnWidths(JSON.stringify({ a: 120, b: "wide", c: null, d: 5000 }))).toEqual({
      a: 120,
      d: MAX_COLUMN_WIDTH,
    });
  });

  test("serializes and updates immutably", () => {
    const widths = { a: 120 };
    const next = withColumnWidth(widths, "b", 300);
    expect(widths).toEqual({ a: 120 });
    expect(next).toEqual({ a: 120, b: 300 });
    expect(parseColumnWidths(serializeColumnWidths(next))).toEqual(next);
  });

  test("keys are per workspace and table", () => {
    expect(columnWidthsKey("ws", "public", "users")).not.toBe(columnWidthsKey("ws", "public", "orders"));
    expect(columnWidthsKey("ws", "public", "users")).toContain("public.users");
  });
});
