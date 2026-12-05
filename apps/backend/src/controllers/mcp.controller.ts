// Streamable HTTP MCP controller (spec §5.2, §12.2), mounted at /mcp by the backend.
// Stateless mode: a fresh server+transport per POST; every tool call re-checks
// binding/policy inside the engine services. Operations are logged by the services
// themselves — no blanket "allowed/success" entry here (that used to mask denials).
import type { Context } from "hono";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { QueryDeckError, getAgentWorkspaces, openDb, serverAddress } from "@querydeck/core";
import { makeMcpServer, getAgentFromRequest } from "@querydeck/mcp";

const { address } = serverAddress();
const db = openDb();

export function mcpHealthHandler(c: Context) {
  return c.json({ ok: true, endpoint: "/mcp", url: `http://${address}/mcp` });
}

export async function mcpPostHandler(c: Context) {
  const agent = getAgentFromRequest(c.req.raw);
  if (!agent) throw new QueryDeckError("unauthorized", "UNAUTHORIZED", 401);
  const body = await c.req.json().catch(() => null);
  // Engine-scoped tool sets (spec §12.2): only expose SQL tools to Postgres-bound agents, etc.
  const server = makeMcpServer(agent, getAgentWorkspaces(db, agent.id));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await server.connect(transport);
  return transport.handleRequest(c.req.raw, { parsedBody: body });
}

// Stateless endpoint: no server-initiated SSE stream (GET) or session teardown (DELETE).
export function mcpMethodNotAllowedHandler(c: Context) {
  return c.json({ error: "method_not_allowed", message: "stateless MCP endpoint — POST only" }, 405);
}
