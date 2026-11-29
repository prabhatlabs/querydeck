// Shared parsed connection-URI shape (spec §7, §8).
// All percent-encoding (e.g. `%20` for space, `%40` for `@`) is decoded
// by the parser in `@querydeck/core` so engine adapters never handle raw encoding.
export interface ConnectionHost {
  /** Decoded hostname without IPv6 brackets (e.g. `::1` for `[::1]`). */
  hostname: string;
  /** Decoded port as string, or null when the URI has no explicit port. */
  port: string | null;
  /** `hostname[:port]` with IPv6 brackets preserved when needed. */
  host: string;
}

export interface ParsedConnectionUri {
  /** Scheme without `:` or `//` (e.g. `postgres`, `postgresql`, `mongodb`, `mongodb+srv`). */
  protocol: string;
  /** Decoded username, or `""` when absent. */
  username: string;
  /** Decoded password, or `""` when absent. */
  password: string;
  /** Decoded hostname of the first host, or `""` when absent (e.g. `postgres:///db`). */
  hostname: string;
  /** First host with port when present (e.g. `db.example.com:5432`). */
  host: string;
  /** Port of the first host, or `null`. */
  port: string | null;
  /** All hosts in order; empty when the URI has no host. Multi-host URIs (PG/Mongo) yield >1. */
  hosts: ConnectionHost[];
  /** Decoded database / default database (pathname without leading `/`), or `""` when absent. */
  database: string;
  /** Decoded query parameters (last value wins). */
  searchParams: Record<string, string>;
  /** Trimmed original URI as supplied (raw spaces kept, passed to drivers). */
  raw: string;
  /** WHATWG-normalized href when available (auto percent-encodes), otherwise `raw`. */
  href: string;
}
