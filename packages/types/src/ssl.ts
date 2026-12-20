export const SSL_MODES = ["disable", "prefer", "require", "verify-ca", "verify-full"] as const;

/**
 * disable: plain connection. prefer: TLS when the server offers it. require: TLS without
 * certificate verification (Postgres) / TLS with the driver default (MongoDB).
 * verify-ca: TLS and the server certificate must chain to the CA (hostname not checked).
 * verify-full: TLS, chain and hostname verified.
 */
export type SslMode = (typeof SSL_MODES)[number];

export const isSslMode = (v: string): v is SslMode => (SSL_MODES as readonly string[]).includes(v);

/** PEM material for TLS, stored encrypted. Never returned by list or detail endpoints. */
export interface TlsConfig {
  caCert?: string;
  clientCert?: string;
  clientKey?: string;
}

/** Partial update: undefined keeps a field, null clears it, a string replaces it. */
export interface TlsInput {
  caCert?: string | null;
  clientCert?: string | null;
  clientKey?: string | null;
}
