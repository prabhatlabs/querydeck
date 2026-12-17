// Server info endpoint (/health) — reports the backend and its co-served MCP endpoint.
export interface HealthResponse {
  ok: boolean;
  service: string;
  version: string;
  pid: number;
  address: string;
  mcp: {
    ok: boolean;
    endpoint: string;
    url: string;
  };
}
