// Connection URI parsing (spec §7, §8). Single source of truth for decoding
// percent-encoded parts of postgres / mongodb URIs (`%20` -> space, `%40` -> `@`, …).
// Engine adapters (`packages/sql`, `packages/mongo`) must import this instead of
// re-parsing with `new URL` or regex — drivers decode username/password but the
// Postgres driver leaves the pathname/database verbatim, so `my%20db` would be
// sent literally without the decoded `database` override.
import type { ConnectionHost, ParsedConnectionUri } from "@querydeck/types";

/** Decode a single URI component, returning the original on malformed `%` sequences. */
function safeDecodeComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
}

function toSearchParamsRecord(params: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of params.entries()) out[k] = v;
  return out;
}

function splitHostsPart(hostsPart: string): ConnectionHost[] {
  const trimmed = hostsPart.trim();
  if (!trimmed) return [];
  const entries: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of trimmed) {
    if (ch === "[") depth += 1;
    if (ch === "]") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      entries.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  entries.push(current);
  return entries
    .map((e) => e.trim())
    .filter(Boolean)
    .map((entry) => {
      const decoded = safeDecodeComponent(entry);
      if (decoded.startsWith("[")) {
        const closeIdx = decoded.indexOf("]");
        if (closeIdx !== -1) {
          const hostname = stripIpv6Brackets(decoded.slice(0, closeIdx + 1));
          const rest = decoded.slice(closeIdx + 1);
          const port = rest.startsWith(":") && rest.length > 1 ? rest.slice(1) : null;
          return { hostname, port, host: decoded };
        }
      }
      const lastColon = decoded.lastIndexOf(":");
      if (lastColon > 0 && decoded.indexOf(":") === lastColon) {
        const hostname = stripIpv6Brackets(decoded.slice(0, lastColon));
        const port = decoded.slice(lastColon + 1) || null;
        return { hostname, port, host: decoded };
      }
      return { hostname: stripIpv6Brackets(decoded), port: null, host: decoded };
    });
}

function hostPartsFromUrl(url: URL): { hosts: ConnectionHost[]; hostname: string; host: string; port: string | null } {
  const decodedHost = safeDecodeComponent(url.host);
  // Single host: URL already split hostname/port (and strips brackets on hostname).
  if (!decodedHost.includes(",")) {
    const hostname = stripIpv6Brackets(safeDecodeComponent(url.hostname));
    const port = url.port || null;
    const hosts = hostname ? [{ hostname, port, host: decodedHost }] : [];
    return { hosts, hostname, host: decodedHost, port };
  }
  // Multi-host parsed by WHATWG URL (e.g. mongodb://u:p@host1,host2/db): split.
  const hosts = splitHostsPart(decodedHost);
  const first = hosts[0];
  return {
    hosts,
    hostname: first?.hostname ?? "",
    host: first?.host ?? decodedHost,
    port: first?.port ?? null,
  };
}

/**
 * Fallback for multi-host URIs that WHATWG `new URL` rejects
 * (e.g. `postgres://u:p@host1:5432,host2:5432/db`). Mirrors the Postgres
 * driver's leniency: authority ends at first `/`/`?`, userinfo ends at last `@`.
 */
function parseFallback(trimmed: string): ParsedConnectionUri {
  const sepIdx = trimmed.indexOf("://");
  if (sepIdx === -1)
    throw new Error("invalid connection URI: missing scheme (expected e.g. postgres:// or mongodb://)");
  const protocol = trimmed.slice(0, sepIdx).toLowerCase();
  const after = trimmed.slice(sepIdx + 3);
  const slashIdx = after.indexOf("/");
  const queryIdx = after.indexOf("?");
  let authorityEnd = after.length;
  if (slashIdx !== -1) authorityEnd = Math.min(authorityEnd, slashIdx);
  if (queryIdx !== -1) authorityEnd = Math.min(authorityEnd, queryIdx);
  const authority = after.slice(0, authorityEnd);
  const rest = after.slice(authorityEnd);
  const restQueryIdx = rest.indexOf("?");
  const rawPath = restQueryIdx === -1 ? rest : rest.slice(0, restQueryIdx);
  const rawSearch = restQueryIdx === -1 ? "" : rest.slice(restQueryIdx + 1);

  const atIdx = authority.lastIndexOf("@");
  const userinfo = atIdx === -1 ? "" : authority.slice(0, atIdx);
  const hostsPart = atIdx === -1 ? authority : authority.slice(atIdx + 1);
  const colonIdx = userinfo.indexOf(":");
  const username = safeDecodeComponent(colonIdx === -1 ? userinfo : userinfo.slice(0, colonIdx));
  const password = colonIdx === -1 ? "" : safeDecodeComponent(userinfo.slice(colonIdx + 1));

  const hosts = splitHostsPart(hostsPart);
  const first = hosts[0];
  const searchParams = toSearchParamsRecord(new URLSearchParams(rawSearch));
  const database = safeDecodeComponent(rawPath.startsWith("/") ? rawPath.slice(1) : rawPath);
  return {
    protocol,
    username,
    password,
    hostname: first?.hostname ?? "",
    host: first?.host ?? "",
    port: first?.port ?? null,
    hosts,
    database,
    searchParams,
    raw: trimmed,
    href: trimmed,
  };
}

/**
 * Parse a postgres / mongodb connection URI, decoding all percent-encoded parts.
 * @throws friendly Error when the URI is empty or has no scheme / is not a URL.
 */
export function parseConnectionUri(rawUri: string): ParsedConnectionUri {
  const trimmed = (rawUri ?? "").trim();
  if (!trimmed) throw new Error("invalid connection URI: empty");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch (e: any) {
    // Only multi-host URIs (`host1:port,host2:port`) are expected to fail `new URL`
    // but still be valid for Postgres/Mongo drivers. Anything else is invalid
    // (e.g. space in hostname, out-of-range port) — fail fast with a friendly message.
    const sepIdx = trimmed.indexOf("://");
    const after = sepIdx === -1 ? "" : trimmed.slice(sepIdx + 3);
    const authority = after.split(/[?/]/)[0] ?? "";
    if (!authority.includes(",")) {
      throw new Error(`invalid connection URI: ${e?.message ?? "not a valid URL"}`);
    }
    return parseFallback(trimmed);
  }
  const protocol = url.protocol.replace(/:$/, "").toLowerCase();
  const username = safeDecodeComponent(url.username);
  const password = safeDecodeComponent(url.password);
  const { hosts, hostname, host, port } = hostPartsFromUrl(url);
  const database = safeDecodeComponent(url.pathname.startsWith("/") ? url.pathname.slice(1) : url.pathname);
  return {
    protocol,
    username,
    password,
    hostname,
    host,
    port,
    hosts,
    database,
    searchParams: toSearchParamsRecord(url.searchParams),
    raw: trimmed,
    href: url.href,
  };
}

export type ConnectionEngine = "postgres" | "mongodb";

/** Structured connection fields for the workspace form. Values are plain text, not encoded. */
export interface ConnectionFields {
  engine: ConnectionEngine;
  host: string;
  port: string;
  database: string;
  username: string;
  password: string;
  /** MongoDB only: use mongodb+srv (no port). */
  srv: boolean;
  /** Extra query parameters, e.g. sslmode=require or authSource=admin. */
  params: Record<string, string>;
}

function bracketHost(host: string): string {
  return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

/** Build a URI from structured fields; every user-supplied part is percent-encoded. */
export function buildConnectionUri(fields: ConnectionFields): string {
  const scheme = fields.engine === "postgres" ? "postgres" : fields.srv ? "mongodb+srv" : "mongodb";
  const userinfo = fields.username
    ? `${encodeURIComponent(fields.username)}${fields.password ? `:${encodeURIComponent(fields.password)}` : ""}@`
    : "";
  const host = bracketHost(fields.host.trim());
  const port = fields.port.trim() && !(fields.engine === "mongodb" && fields.srv) ? `:${fields.port.trim()}` : "";
  const database = fields.database.trim() ? `/${encodeURIComponent(fields.database.trim())}` : "";
  const query = new URLSearchParams(
    Object.entries(fields.params).filter(([key, value]) => key.trim() && value.trim()),
  ).toString();
  return `${scheme}://${userinfo}${host}${port}${database}${query ? `?${query}` : ""}`;
}

/**
 * Fields from a stored URI, for prefilling the form. Null for multi-host URIs or
 * URIs the form cannot represent; the caller then falls back to raw URI mode.
 */
export function connectionFieldsFromUri(rawUri: string): ConnectionFields | null {
  const parsed = parseConnectionUri(rawUri);
  if (parsed.hosts.length > 1) return null;
  const protocol = parsed.protocol;
  const engine: ConnectionEngine | null =
    protocol === "postgres" || protocol === "postgresql" ? "postgres" : protocol.startsWith("mongodb") ? "mongodb" : null;
  if (!engine) return null;
  return {
    engine,
    host: parsed.hostname,
    port: parsed.port ?? "",
    database: parsed.database,
    username: parsed.username,
    password: parsed.password,
    srv: protocol === "mongodb+srv",
    params: { ...parsed.searchParams },
  };
}
