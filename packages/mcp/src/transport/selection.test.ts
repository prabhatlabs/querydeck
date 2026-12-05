import { describe, expect, test } from "bun:test";
import type { AgentWorkspace } from "@querydeck/types";
import { extractToken, toolGroups } from "./selection.js";

describe("extractToken", () => {
  test("prefers x-querydeck-token", () => {
    const headers = new Headers({ "x-querydeck-token": "querydeck_abc", authorization: "Bearer other" });
    expect(extractToken({ headers })).toBe("querydeck_abc");
  });

  test("accepts a Bearer token", () => {
    const headers = new Headers({ authorization: "Bearer querydeck_bearer" });
    expect(extractToken({ headers })).toBe("querydeck_bearer");
  });

  test("handles node-style header objects and arrays", () => {
    expect(extractToken({ headers: { "x-querydeck-token": "querydeck_node" } })).toBe("querydeck_node");
    expect(extractToken({ headers: { "x-querydeck-token": ["querydeck_arr"] } })).toBe("querydeck_arr");
  });

  test("returns null for missing or empty tokens", () => {
    expect(extractToken({})).toBeNull();
    expect(extractToken({ headers: new Headers() })).toBeNull();
    expect(extractToken({ headers: new Headers({ authorization: "Basic abc" }) })).toBeNull();
    expect(extractToken({ headers: new Headers({ authorization: "Bearer   " }) })).toBeNull();
  });
});

describe("toolGroups (engine-scoped tool visibility)", () => {
  const ws = (engine: AgentWorkspace["engine"]): AgentWorkspace => ({ id: engine, name: engine, engine });

  test("postgres-only agents see SQL tools only", () => {
    expect(toolGroups([ws("postgres")])).toEqual({ sql: true, mongo: false });
  });

  test("mongodb-only agents see Mongo tools only", () => {
    expect(toolGroups([ws("mongodb")])).toEqual({ sql: false, mongo: true });
  });

  test("unbound agents see neither engine group", () => {
    expect(toolGroups([])).toEqual({ sql: false, mongo: false });
  });

  test("mixed bindings see both", () => {
    expect(toolGroups([ws("postgres"), ws("mongodb")])).toEqual({ sql: true, mongo: true });
  });
});
