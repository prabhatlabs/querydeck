import {
  buildConnectionUri,
  connectionFieldsFromUri,
  type ConnectionEngine,
} from "@querydeck/core/uri";
import { SSL_MODES, type SslMode, type TlsInput } from "@querydeck/types";

export type ConnectionMode = "fields" | "uri";

/** Editable structured connection fields; `paramsText` is one `key=value` per line. */
export interface ConnectionDraft {
  engine: ConnectionEngine;
  host: string;
  port: string;
  database: string;
  username: string;
  password: string;
  srv: boolean;
  paramsText: string;
}

export const DEFAULT_PORTS: Record<ConnectionEngine, string> = {
  postgres: "5432",
  mongodb: "27017",
};

export function defaultConnectionDraft(engine: ConnectionEngine): ConnectionDraft {
  if (engine === "postgres") {
    return {
      engine,
      host: "127.0.0.1",
      port: "5432",
      database: "querydeck",
      username: "querydeck",
      password: "querydeck",
      srv: false,
      paramsText: "",
    };
  }
  return {
    engine,
    host: "127.0.0.1",
    port: "27017",
    database: "",
    username: "",
    password: "",
    srv: false,
    paramsText: "",
  };
}

function paramsToText(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
}

export type ParamsParseResult =
  | { ok: true; params: Record<string, string> }
  | { ok: false; error: string };

export function parseConnectionParamsText(text: string): ParamsParseResult {
  const params: Record<string, string> = {};
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!.trim();
    if (!line) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) return { ok: false, error: `Parameter on line ${i + 1} must be key=value.` };
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (!key || /\s/.test(key)) return { ok: false, error: `Parameter on line ${i + 1} has an invalid key.` };
    params[key] = value;
  }
  return { ok: true, params };
}

export interface ConnectionUriResult {
  uri: string;
  error: string | null;
}

export function connectionUriFromDraft(draft: ConnectionDraft): ConnectionUriResult {
  const host = draft.host.trim();
  if (!host) return { uri: "", error: "Host is required." };
  const port = draft.port.trim();
  const portIgnored = draft.engine === "mongodb" && draft.srv;
  if (port && !portIgnored) {
    const portNumber = Number(port);
    if (!/^\d+$/.test(port) || portNumber < 1 || portNumber > 65535) {
      return { uri: "", error: "Port must be a number between 1 and 65535." };
    }
  }
  const parsed = parseConnectionParamsText(draft.paramsText);
  if (!parsed.ok) return { uri: "", error: parsed.error };
  const uri = buildConnectionUri({
    engine: draft.engine,
    host,
    port,
    database: draft.database,
    username: draft.username,
    password: draft.password,
    srv: draft.srv,
    params: parsed.params,
  });
  return { uri, error: null };
}

/** Structured fields from a URI, or null when it cannot be represented (multi-host / invalid). */
export function connectionDraftFromUri(rawUri: string): ConnectionDraft | null {
  try {
    const fields = connectionFieldsFromUri(rawUri);
    if (!fields || !fields.host) return null;
    return {
      engine: fields.engine,
      host: fields.host,
      port: fields.port,
      database: fields.database,
      username: fields.username,
      password: fields.password,
      srv: fields.srv,
      paramsText: paramsToText(fields.params),
    };
  } catch {
    return null;
  }
}

function isDefaultDraft(draft: ConnectionDraft): boolean {
  const defaults = defaultConnectionDraft(draft.engine);
  return (
    draft.host === defaults.host &&
    draft.port === defaults.port &&
    draft.database === defaults.database &&
    draft.username === defaults.username &&
    draft.password === defaults.password &&
    draft.srv === defaults.srv &&
    draft.paramsText === defaults.paramsText
  );
}

export function switchConnectionEngine(draft: ConnectionDraft, engine: ConnectionEngine): ConnectionDraft {
  if (draft.engine === engine) return draft;
  if (isDefaultDraft(draft)) return defaultConnectionDraft(engine);
  const port =
    !draft.port.trim() || draft.port === DEFAULT_PORTS[draft.engine] ? DEFAULT_PORTS[engine] : draft.port;
  return { ...draft, engine, port, srv: engine === "mongodb" ? draft.srv : false };
}

export interface StoredConnectionState {
  mode: ConnectionMode;
  draft: ConnectionDraft;
  uri: string;
  uriRedacted: boolean;
  baselineUri: string;
}

/** Pick the initial connection editor state from the edit dialog's stored/redacted URI pair. */
export function storedConnectionState(
  engine: ConnectionEngine,
  storedUri: string | null | undefined,
  redactedUri: string | null | undefined,
): StoredConnectionState {
  const fallback = defaultConnectionDraft(engine);
  if (storedUri) {
    const draft = connectionDraftFromUri(storedUri);
    if (draft) {
      const uri = connectionUriFromDraft(draft).uri;
      return { mode: "fields", draft, uri, uriRedacted: false, baselineUri: uri };
    }
    return { mode: "uri", draft: fallback, uri: storedUri, uriRedacted: false, baselineUri: storedUri };
  }
  if (redactedUri) {
    return { mode: "uri", draft: fallback, uri: redactedUri, uriRedacted: true, baselineUri: redactedUri };
  }
  return { mode: "uri", draft: fallback, uri: "", uriRedacted: false, baselineUri: "" };
}

export interface TlsDraft {
  caCert: string;
  clientCert: string;
  clientKey: string;
  clearCaCert: boolean;
  clearClientCert: boolean;
}

export const EMPTY_TLS_DRAFT: TlsDraft = {
  caCert: "",
  clientCert: "",
  clientKey: "",
  clearCaCert: false,
  clearClientCert: false,
};

export interface StoredTlsFlags {
  hasCaCert: boolean;
  hasClientCert: boolean;
}

export type TlsPatchResult = { ok: true; patch: TlsInput | undefined } | { ok: false; error: string };

const PEM_PATTERN = /-----BEGIN [A-Z0-9 ]+-----/;

export function hasTlsPatch(patch: TlsInput | undefined): boolean {
  return !!patch && Object.keys(patch).length > 0;
}

/** Build the partial TLS update: blank keeps stored material, explicit clear sends null. */
export function buildTlsPatch(draft: TlsDraft, stored: StoredTlsFlags): TlsPatchResult {
  const patch: TlsInput = {};
  const caCert = draft.caCert.trim();
  if (caCert) {
    if (!PEM_PATTERN.test(caCert)) {
      return { ok: false, error: "CA certificate must be PEM text (-----BEGIN ... -----)." };
    }
    patch.caCert = caCert;
  } else if (draft.clearCaCert && stored.hasCaCert) {
    patch.caCert = null;
  }

  const clientCert = draft.clientCert.trim();
  const clientKey = draft.clientKey.trim();
  if (clientCert || clientKey) {
    if (!clientCert || !clientKey) {
      return { ok: false, error: "Client certificate and client key must be provided together." };
    }
    if (!PEM_PATTERN.test(clientCert)) {
      return { ok: false, error: "Client certificate must be PEM text (-----BEGIN ... -----)." };
    }
    if (!PEM_PATTERN.test(clientKey)) {
      return { ok: false, error: "Client key must be PEM text (-----BEGIN ... -----)." };
    }
    patch.clientCert = clientCert;
    patch.clientKey = clientKey;
  } else if (draft.clearClientCert && stored.hasClientCert) {
    patch.clientCert = null;
    patch.clientKey = null;
  }

  return { ok: true, patch: hasTlsPatch(patch) ? patch : undefined };
}

const SSL_LABELS: Record<SslMode, string> = {
  disable: "Disable",
  prefer: "Prefer",
  require: "Require",
  "verify-ca": "Verify CA",
  "verify-full": "Verify full",
};

export function sslModeLabel(mode: SslMode): string {
  return SSL_LABELS[mode];
}

export function sslModeDescription(engine: ConnectionEngine, mode: SslMode): string {
  if (mode === "disable") return "No TLS — for local databases or trusted networks only.";
  if (mode === "prefer") {
    return engine === "postgres"
      ? "Use TLS when the server offers it, without certificate verification."
      : "Use the driver/URI TLS defaults (mongodb+srv enables TLS automatically).";
  }
  if (mode === "require") {
    return engine === "postgres"
      ? "Always encrypt, but do not verify the server certificate."
      : "Always use TLS with the driver's default verification (system CA and hostname).";
  }
  if (mode === "verify-ca") {
    return "Require TLS and verify the server certificate chain against the configured CA, without hostname checks.";
  }
  return "Require TLS, verify the server certificate chain against the configured CA, and verify the hostname.";
}

export function sslModeOptions(engine: ConnectionEngine): { value: SslMode; label: string; description: string }[] {
  return SSL_MODES.map((value) => ({
    value,
    label: sslModeLabel(value),
    description: sslModeDescription(engine, value),
  }));
}
