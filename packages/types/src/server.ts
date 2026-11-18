// Server info endpoints (/health, /mcp-health) — consumed by the UI status chips.
export interface HealthResponse {
  ok: boolean;
  service: string;
  version: string;
  pid: number;
  address: string;
}

export interface McpHealthResponse {
  ok: boolean;
  endpoint: string;
  url: string;
}
