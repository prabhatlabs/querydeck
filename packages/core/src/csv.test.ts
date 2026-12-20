import { describe, expect, test } from "bun:test";
import { CsvParseError, parseCsv } from "./csv.js";

describe("parseCsv", () => {
  test("parses headers, rows, CRLF, BOM and trailing newline", () => {
    const text = '\uFEFFid,name,notes\r\n1,Ada,"hello, world"\r\n2,Ben,"line1\nline2"\r\n';
    expect(parseCsv(text)).toEqual([
      ["id", "name", "notes"],
      ["1", "Ada", "hello, world"],
      ["2", "Ben", "line1\nline2"],
    ]);
  });

  test("handles escaped quotes, empty cells, delimiters and skipped blank lines", () => {
    expect(parseCsv('a,b\n\n1,"say ""hi"""\n,\n')).toEqual([
      ["a", "b"],
      ["1", 'say "hi"'],
      ["", ""],
    ]);
  });

  test("preserves quoted empty values and leading/trailing spaces", () => {
    expect(parseCsv('""\n" padded "\n')).toEqual([[""], [" padded "]]);
  });

  test("supports custom delimiter and CR-only line endings", () => {
    expect(parseCsv("a;b\r1;2", { delimiter: ";" })).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  test("rejects malformed quoting", () => {
    expect(() => parseCsv('a,b\n"unterminated')).toThrow(CsvParseError);
    expect(() => parseCsv('a,"b"c')).toThrow(CsvParseError);
  });
});
