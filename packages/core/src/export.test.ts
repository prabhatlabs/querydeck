import { describe, expect, test } from "bun:test";
import { buildExportPayload, toCsv } from "./export.js";

describe("toCsv", () => {
  test("quotes separators and neutralizes spreadsheet formulas", () => {
    const csv = toCsv(["name", "note"], [{ name: "a,b", note: "=1+1" }]);
    expect(csv).toBe('name,note\n"a,b",\'=1+1');
  });
});

describe("buildExportPayload", () => {
  test("builds a CSV payload with a safe filename and truncation flag", () => {
    const payload = buildExportPayload({
      rows: [{ id: 1 }],
      columns: ["id"],
      format: "csv",
      name: "my table/name",
      total: 2,
    });
    expect(payload.contentType).toBe("text/csv");
    expect(payload.filename).toBe("my_table_name.csv");
    expect(payload.truncated).toBe(true);
  });

  test("builds a JSON payload without truncation", () => {
    const payload = buildExportPayload({
      rows: [{ id: 1 }],
      columns: ["id"],
      format: "json",
      name: "t",
      total: 1,
    });
    expect(payload.contentType).toBe("application/json");
    expect(payload.truncated).toBe(false);
  });
});
