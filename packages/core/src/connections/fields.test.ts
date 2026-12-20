import { describe, expect, test } from "bun:test";
import { buildConnectionUri, connectionFieldsFromUri, parseConnectionUri } from "./uri.js";

describe("buildConnectionUri", () => {
  test("encodes credentials and the database name", () => {
    const uri = buildConnectionUri({
      engine: "postgres",
      host: "db.example.com",
      port: "5432",
      database: "my db",
      username: "user@corp",
      password: "p@ss:word/1",
      srv: false,
      params: { sslmode: "verify-full" },
    });
    expect(uri).toBe("postgres://user%40corp:p%40ss%3Aword%2F1@db.example.com:5432/my%20db?sslmode=verify-full");
    expect(parseConnectionUri(uri).password).toBe("p@ss:word/1");
    expect(parseConnectionUri(uri).database).toBe("my db");
  });

  test("brackets IPv6 hosts and omits empty parts", () => {
    expect(
      buildConnectionUri({
        engine: "mongodb",
        host: "::1",
        port: "27017",
        database: "",
        username: "",
        password: "",
        srv: false,
        params: {},
      }),
    ).toBe("mongodb://[::1]:27017");
  });

  test("uses mongodb+srv without a port", () => {
    expect(
      buildConnectionUri({
        engine: "mongodb",
        host: "cluster0.example.net",
        port: "27017",
        database: "app",
        username: "u",
        password: "p",
        srv: true,
        params: { retryWrites: "true" },
      }),
    ).toBe("mongodb+srv://u:p@cluster0.example.net/app?retryWrites=true");
  });
});

describe("connectionFieldsFromUri", () => {
  test("round-trips a single-host URI", () => {
    const fields = connectionFieldsFromUri("postgres://u:p%40w@localhost:5432/app?sslmode=require");
    expect(fields).toEqual({
      engine: "postgres",
      host: "localhost",
      port: "5432",
      database: "app",
      username: "u",
      password: "p@w",
      srv: false,
      params: { sslmode: "require" },
    });
  });

  test("returns null for multi-host URIs so the form stays in URI mode", () => {
    expect(connectionFieldsFromUri("postgres://u:p@h1:5432,h2:5432/db")).toBeNull();
  });
});
