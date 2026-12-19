// Cancel endpoints (POST /api/sql/cancel, /api/mongo/cancel): true when a running
// statement was found under the request id and its cancel was signalled.
export interface CancelQueryResponse {
  canceled: boolean;
}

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
