import { describe, expect, test } from "bun:test";
import {
  EMPTY_TLS_DRAFT,
  buildTlsPatch,
  connectionDraftFromUri,
  connectionUriFromDraft,
  defaultConnectionDraft,
  parseConnectionParamsText,
  sslModeOptions,
  storedConnectionState,
  switchConnectionEngine,
} from "./workspaceForm";

const CA = "-----BEGIN CERTIFICATE-----\nMIIBCA\n-----END CERTIFICATE-----";
const CERT = "-----BEGIN CERTIFICATE-----\nMIIBCL\n-----END CERTIFICATE-----";
const KEY = "-----BEGIN PRIVATE KEY-----\nMIIBKY\n-----END PRIVATE KEY-----";

describe("structured connection fields", () => {
  test("default port follows the engine and resets untouched defaults", () => {
    const mongo = switchConnectionEngine(defaultConnectionDraft("postgres"), "mongodb");
    expect(mongo).toEqual(defaultConnectionDraft("mongodb"));
    expect(mongo.port).toBe("27017");
    expect(switchConnectionEngine(mongo, "postgres").port).toBe("5432");
  });

  test("switching engine keeps custom values but swaps a standard port", () => {
    const custom = { ...defaultConnectionDraft("postgres"), host: "db.internal", port: "6543" };
    const switched = switchConnectionEngine(custom, "mongodb");
    expect(switched.host).toBe("db.internal");
    expect(switched.port).toBe("6543");
    expect(switchConnectionEngine({ ...custom, port: "5432" }, "mongodb").port).toBe("27017");
  });

  test("builds and parses a draft with encoded credentials and query parameters", () => {
    const draft = {
      engine: "postgres" as const,
      host: "db.example.com",
      port: "5432",
      database: "my db",
      username: "user@corp",
      password: "p@ss:word/1",
      srv: false,
      paramsText: "sslmode=verify-full\napplication_name=my app",
    };
    const result = connectionUriFromDraft(draft);
    expect(result.error).toBeNull();
    expect(result.uri).toBe(
      "postgres://user%40corp:p%40ss%3Aword%2F1@db.example.com:5432/my%20db?sslmode=verify-full&application_name=my+app",
    );
    expect(connectionDraftFromUri(result.uri)).toEqual(draft);
  });

  test("omits the port for a MongoDB SRV draft", () => {
    const result = connectionUriFromDraft({
      ...defaultConnectionDraft("mongodb"),
      host: "cluster0.example.net",
      port: "27017",
      srv: true,
    });
    expect(result.uri).toBe("mongodb+srv://cluster0.example.net");
  });

  test("validates host, port and parameter lines", () => {
    expect(connectionUriFromDraft({ ...defaultConnectionDraft("postgres"), host: " " }).error).toBe(
      "Host is required.",
    );
    expect(connectionUriFromDraft({ ...defaultConnectionDraft("postgres"), port: "70000" }).error).toContain(
      "Port must be",
    );
    expect(parseConnectionParamsText("missing-equals")).toEqual({
      ok: false,
      error: "Parameter on line 1 must be key=value.",
    });
  });

  test("cannot convert multi-host URIs to fields", () => {
    expect(connectionDraftFromUri("postgres://u:p@h1:5432,h2:5432/db")).toBeNull();
  });

  test("stored connection state prefers fields, then falls back to redacted or raw URI mode", () => {
    const fields = storedConnectionState("postgres", "postgres://u:p@localhost/app?sslmode=require", null);
    expect(fields.mode).toBe("fields");
    expect(fields.draft.password).toBe("p");
    expect(fields.uri).toBe("postgres://u:p@localhost/app?sslmode=require");

    const multiHost = storedConnectionState("postgres", "postgres://u:p@h1:5432,h2:5432/db", null);
    expect(multiHost.mode).toBe("uri");
    expect(multiHost.uri).toBe("postgres://u:p@h1:5432,h2:5432/db");

    const redacted = storedConnectionState("postgres", null, "postgres://u:***@localhost/app");
    expect(redacted.mode).toBe("uri");
    expect(redacted.uriRedacted).toBe(true);
    expect(redacted.baselineUri).toBe("postgres://u:***@localhost/app");
  });
});

describe("TLS draft patch", () => {
  const storedNone = { hasCaCert: false, hasClientCert: false };
  const storedBoth = { hasCaCert: true, hasClientCert: true };

  test("returns no patch when everything is left blank", () => {
    expect(buildTlsPatch(EMPTY_TLS_DRAFT, storedBoth)).toEqual({ ok: true, patch: undefined });
  });

  test("trims new PEM material and pairs client cert/key", () => {
    expect(buildTlsPatch({ ...EMPTY_TLS_DRAFT, caCert: `  ${CA}  ` }, storedNone)).toEqual({
      ok: true,
      patch: { caCert: CA },
    });
    expect(
      buildTlsPatch({ ...EMPTY_TLS_DRAFT, clientCert: CERT, clientKey: ` ${KEY}\n` }, storedNone),
    ).toEqual({
      ok: true,
      patch: { clientCert: CERT, clientKey: KEY },
    });
    expect(buildTlsPatch({ ...EMPTY_TLS_DRAFT, clientCert: CERT }, storedNone)).toEqual({
      ok: false,
      error: "Client certificate and client key must be provided together.",
    });
  });

  test("explicitly clears only stored material", () => {
    expect(buildTlsPatch({ ...EMPTY_TLS_DRAFT, clearCaCert: true }, storedBoth)).toEqual({
      ok: true,
      patch: { caCert: null },
    });
    expect(buildTlsPatch({ ...EMPTY_TLS_DRAFT, clearClientCert: true }, storedBoth)).toEqual({
      ok: true,
      patch: { clientCert: null, clientKey: null },
    });
    expect(buildTlsPatch({ ...EMPTY_TLS_DRAFT, clearCaCert: true }, storedNone)).toEqual({
      ok: true,
      patch: undefined,
    });
  });

  test("rejects non-PEM input", () => {
    expect(buildTlsPatch({ ...EMPTY_TLS_DRAFT, caCert: "not-a-cert" }, storedNone).ok).toBe(false);
  });
});

describe("SSL mode options", () => {
  test("lists all five modes with engine-specific descriptions", () => {
    const pg = sslModeOptions("postgres");
    expect(pg.map((o) => o.value)).toEqual(["disable", "prefer", "require", "verify-ca", "verify-full"]);
    expect(pg.find((o) => o.value === "verify-ca")?.description).toContain("without hostname");
    expect(sslModeOptions("mongodb").find((o) => o.value === "require")?.description).toContain("default verification");
  });
});
