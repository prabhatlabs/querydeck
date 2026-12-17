import { describe, expect, test } from "bun:test";
import { DEFAULT_LOG_RETENTION } from "@querydeck/types";
import { memoryDb } from "../testing/db.js";
import { getLogRetention, setLogRetention } from "./service.js";

describe("log retention setting", () => {
  test("defaults to 14 days when unset", () => {
    const db = memoryDb();
    expect(DEFAULT_LOG_RETENTION).toBe("14");
    expect(getLogRetention(db)).toBe("14");
  });

  test("persists a selected retention", () => {
    const db = memoryDb();
    setLogRetention(db, "never");
    expect(getLogRetention(db)).toBe("never");
    setLogRetention(db, "7");
    expect(getLogRetention(db)).toBe("7");
  });

  test("falls back to the default for an invalid stored value", () => {
    const db = memoryDb();
    db.prepare(`INSERT INTO app_settings (key, value) VALUES ('log_retention', 'bogus')`).run();
    expect(getLogRetention(db)).toBe(DEFAULT_LOG_RETENTION);
  });
});
