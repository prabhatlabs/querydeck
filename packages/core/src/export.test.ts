import { describe, expect, test } from "bun:test";
import { buildExportPayload, streamExport, toCsv } from "./export.js";

async function* rowsOf(rows: Record<string, unknown>[]) {
  for (const row of rows) yield row;
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(stream).text();
}

describe("streamExport", () => {
  test("streams CSV with a header and escaped cells", async () => {
    const done: unknown[] = [];
    const out = streamExport({
      rows: rowsOf([{ id: 1, note: "a,b" }, { id: 2, note: null }]),
      columns: ["id", "note"],
      format: "csv",
      name: "t",
      onDone: (o) => done.push(o),
    });
    expect(await readAll(out.body)).toBe('id,note\n1,"a,b"\n2,\n');
    expect(out.filename).toBe("t.csv");
    expect(done).toEqual([{ rows: 2, error: undefined }]);
  });

  test("streams a valid JSON array, including the empty case", async () => {
    const full = streamExport({ rows: rowsOf([{ a: 1 }, { a: 2 }]), columns: ["a"], format: "json", name: "t" });
    expect(JSON.parse(await readAll(full.body))).toEqual([{ a: 1 }, { a: 2 }]);
    const empty = streamExport({ rows: rowsOf([]), columns: ["a"], format: "json", name: "t" });
    expect(JSON.parse(await readAll(empty.body))).toEqual([]);
  });

  test("reports a source error once", async () => {
    const done: { rows: number; error?: unknown }[] = [];
    async function* failing() {
      yield { a: 1 };
      throw new Error("boom");
    }
    const out = streamExport({
      rows: failing(),
      columns: ["a"],
      format: "csv",
      name: "t",
      onDone: (o) => done.push(o),
    });
    await expect(readAll(out.body)).rejects.toThrow("boom");
    expect(done).toHaveLength(1);
    expect(done[0]!.rows).toBe(1);
  });
});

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
