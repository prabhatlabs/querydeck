import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { bodyLimitGuard, isImportPath } from "./middleware.js";

function testApp() {
  const app = new Hono();
  app.use("*", bodyLimitGuard);
  app.post("*", async (c) => c.json({ length: (await c.req.text()).length }));
  return app;
}

describe("bodyLimitGuard", () => {
  test("identifies the import endpoints", () => {
    expect(isImportPath("/api/sql/import")).toBe(true);
    expect(isImportPath("/api/mongo/import")).toBe(true);
    expect(isImportPath("/api/sql/query")).toBe(false);
    expect(isImportPath("/mcp")).toBe(false);
  });

  test("keeps the 1MB default limit everywhere else", async () => {
    const app = testApp();
    const small = await app.request("/api/sql/query", { method: "POST", body: "a".repeat(1000) });
    expect(small.status).toBe(200);
    const big = await app.request("/api/sql/query", { method: "POST", body: "a".repeat(1_000_001) });
    expect(big.status).toBe(413);
  });

  test("allows larger bodies on import endpoints", async () => {
    const app = testApp();
    const body = "a".repeat(2_000_000);
    const sql = await app.request("/api/sql/import", { method: "POST", body });
    expect(sql.status).toBe(200);
    const mongo = await app.request("/api/mongo/import", { method: "POST", body });
    expect(mongo.status).toBe(200);
  });
});
