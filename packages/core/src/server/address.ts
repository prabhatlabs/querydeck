// Server bind address (spec §4). Single source of truth for QUERYDECK_HOST / QUERYDECK_PORT
// so /health, /mcp-health and the HTTP listener never disagree on the defaults.
const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 3101;

/** Resolve the configured bind address. `address` is `host:port` for display. */
export function serverAddress(): { host: string; port: number; address: string } {
  const host = process.env.QUERYDECK_HOST ?? DEFAULT_HOST;
  const port = Number(process.env.QUERYDECK_PORT ?? DEFAULT_PORT);
  return { host, port, address: `${host}:${port}` };
}
