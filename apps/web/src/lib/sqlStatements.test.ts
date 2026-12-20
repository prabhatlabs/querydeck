import { describe, expect, test } from "bun:test";
import { splitSqlStatements, statementAtCursor } from "./sqlStatements";

describe("splitSqlStatements", () => {
  test("splits on top-level semicolons and trims", () => {
    const slices = splitSqlStatements("SELECT 1;\n  SELECT 2 ;\n");
    expect(slices.map((s) => s.text)).toEqual(["SELECT 1", "SELECT 2"]);
    expect(slices[0]).toMatchObject({ start: 0, end: 8 });
  });

  test("a statement without a trailing semicolon is still a slice", () => {
    expect(splitSqlStatements("SELECT 1").map((s) => s.text)).toEqual(["SELECT 1"]);
  });

  test("semicolons inside strings, dollar quotes and comments do not split", () => {
    const sql = [
      `SELECT ';' AS a;`,
      `SELECT $$ x; y $$ AS b;`,
      `SELECT $tag$ ; $tag$ AS c;`,
      `SELECT "-- ;" AS d /* ; */;`,
      `-- ; not a split`,
      `SELECT 5;`,
    ].join("\n");
    expect(splitSqlStatements(sql).map((s) => s.text)).toEqual([
      `SELECT ';' AS a`,
      `SELECT $$ x; y $$ AS b`,
      `SELECT $tag$ ; $tag$ AS c`,
      `SELECT "-- ;" AS d /* ; */`,
      `-- ; not a split\nSELECT 5`,
    ]);
  });

  test("doubled quotes stay inside the literal", () => {
    expect(splitSqlStatements("SELECT 'it''s; ok'; SELECT 2;").map((s) => s.text)).toEqual([
      "SELECT 'it''s; ok'",
      "SELECT 2",
    ]);
  });

  test("empty statements are dropped", () => {
    expect(splitSqlStatements(";;  ;").map((s) => s.text)).toEqual([]);
  });
});

describe("statementAtCursor", () => {
  const sql = "SELECT 1;\nSELECT 2;\nSELECT 3";

  test("picks the statement containing the cursor", () => {
    expect(statementAtCursor(sql, 3)).toBe("SELECT 1");
    expect(statementAtCursor(sql, 12)).toBe("SELECT 2");
    expect(statementAtCursor(sql, sql.length)).toBe("SELECT 3");
  });

  test("a semicolon belongs to the statement it terminates", () => {
    expect(statementAtCursor(sql, 8)).toBe("SELECT 1");
  });

  test("cursor right after a semicolon resolves to that statement, not the buffer", () => {
    expect(statementAtCursor(sql, 9)).toBe("SELECT 1");
    expect(statementAtCursor("SELECT 1;", 9)).toBe("SELECT 1");
    // One character later (past the newline) the next statement owns the cursor.
    expect(statementAtCursor(sql, 10)).toBe("SELECT 2");
  });

  test("cursor in a leading empty segment resolves to the next statement", () => {
    expect(statementAtCursor(";SELECT 1;", 0)).toBe("SELECT 1");
  });

  test("clamps out-of-range offsets", () => {
    expect(statementAtCursor(sql, -5)).toBe("SELECT 1");
    expect(statementAtCursor(sql, 9999)).toBe("SELECT 3");
  });

  test("returns null for an empty buffer", () => {
    expect(statementAtCursor("   \n", 1)).toBeNull();
  });
});
