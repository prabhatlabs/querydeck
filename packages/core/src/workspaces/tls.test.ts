import { describe, expect, test } from "bun:test";
import { memoryDb } from "../testing/db.js";
import { createWorkspace, getTlsConfig, previewTlsConfig, tlsFromInput, updateWorkspace } from "./service.js";

const CA = "-----BEGIN CERTIFICATE-----\nMIIBCA\n-----END CERTIFICATE-----";
const CERT = "-----BEGIN CERTIFICATE-----\nMIIBCL\n-----END CERTIFICATE-----";
const KEY = "-----BEGIN PRIVATE KEY-----\nMIIBKY\n-----END PRIVATE KEY-----";

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
    return undefined;
  } catch (err) {
    return (err as { code?: string }).code;
  }
}

describe("workspace TLS storage", () => {
  test("persists TLS material encrypted, never as plaintext in the row", () => {
    const db = memoryDb();
    const ws = createWorkspace(db, { name: "tls", engine: "postgres", tls: { caCert: CA } });
    expect(getTlsConfig(db, ws.id)).toEqual({ caCert: CA });
    const row = db.prepare(`SELECT tls_config_enc FROM workspaces WHERE id = ?`).get(ws.id) as {
      tls_config_enc: string;
    };
    expect(row.tls_config_enc).not.toContain("BEGIN CERTIFICATE");
  });

  test("session-only credentials keep TLS in memory and leave the column empty", () => {
    const db = memoryDb();
    const ws = createWorkspace(db, {
      name: "session",
      engine: "postgres",
      tls: { caCert: CA },
      persistCredentials: false,
    });
    expect(getTlsConfig(db, ws.id)).toEqual({ caCert: CA });
    const row = db.prepare(`SELECT tls_config_enc FROM workspaces WHERE id = ?`).get(ws.id) as {
      tls_config_enc: string | null;
    };
    expect(row.tls_config_enc).toBeNull();
  });

  test("update keeps unspecified fields, null clears one, and replaces the rest", () => {
    const db = memoryDb();
    const ws = createWorkspace(db, {
      name: "edit",
      engine: "postgres",
      tls: { caCert: CA, clientCert: CERT, clientKey: KEY },
    });
    updateWorkspace(db, ws.id, { tls: { clientCert: null, clientKey: null } });
    expect(getTlsConfig(db, ws.id)).toEqual({ caCert: CA });
    updateWorkspace(db, ws.id, { tls: { caCert: null } });
    expect(getTlsConfig(db, ws.id)).toBeNull();
  });

  test("a client certificate needs its key and every value must be PEM", () => {
    expect(codeOf(() => tlsFromInput({ clientCert: CERT }))).toBe("INVALID_TLS");
    expect(codeOf(() => tlsFromInput({ caCert: "not a certificate" }))).toBe("INVALID_TLS");
    expect(tlsFromInput({ caCert: CA, clientCert: CERT, clientKey: KEY })).toEqual({
      caCert: CA,
      clientCert: CERT,
      clientKey: KEY,
    });
  });

  test("previewTlsConfig applies a patch without saving it", () => {
    const db = memoryDb();
    const ws = createWorkspace(db, { name: "preview", engine: "postgres", tls: { caCert: CA } });
    expect(previewTlsConfig(db, ws.id, { caCert: null })).toBeNull();
    expect(getTlsConfig(db, ws.id)).toEqual({ caCert: CA });
  });
});
