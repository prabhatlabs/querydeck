// Shared TLS material mapping: stored PEM text → the `ca` / `cert` / `key` option names
// both drivers accept. Engine-specific verification rules stay in each engine client.
import type { TlsConfig } from "@querydeck/types";

export interface TlsMaterial {
  ca?: string;
  cert?: string;
  key?: string;
}

export function tlsMaterial(tls: TlsConfig | null | undefined): TlsMaterial | undefined {
  if (!tls) return undefined;
  const out: TlsMaterial = {};
  if (tls.caCert) out.ca = tls.caCert;
  if (tls.clientCert) out.cert = tls.clientCert;
  if (tls.clientKey) out.key = tls.clientKey;
  return Object.keys(out).length > 0 ? out : undefined;
}
