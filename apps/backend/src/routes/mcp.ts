// Streamable HTTP MCP mounted in the running app (spec §5.2, §12.2).
import { Hono } from "hono";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { openDb, logQuery, serverAddress } from "@dbhub/core";
import { makeMcpServer, getAgentFromRequest } from "@dbhub/mcp";

const db = openDb();
const { address } = serverAddress();
export const mcpRoute = new Hono();

mcpRoute.get("/mcp-health", (c) => c.json({ ok: true, endpoint: "/mcp", url: `http://${address}/mcp` }));

mcpRoute.post("/mcp", async (c) => {
  const agent = getAgentFromRequest(c.req.raw);
  const started = Date.now();
  const body = await c.req.json().catch(() => null);
  const op = typeof body?.method === "string" ? `mcp:${body.method}` : "mcp:post";
  if (!agent) {
    return c.json({ error: "unauthorized" }, 401);
  }
  try {
    const server = makeMcpServer(agent, { http: true });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    const res = await transport.handleRequest(c.req.raw, { parsedBody: body });
    logQuery(db, { duration_ms: Date.now() - started, actor_type: "agent", actor_id: agent.id, workspace_id: null, operation: op, policy_decision: "allowed", status: "success", summary: "mcp handled" });
    return res;
  } catch (err: any) {
    logQuery(db, { duration_ms: Date.now() - started, actor_type: "agent", actor_id: agent.id, workspace_id: null, operation: op, policy_decision: "allowed", status: "failure", summary: String(err?.message ?? err).slice(0, 200) });
    return c.json({ error: "internal", detail: String(err?.message ?? err) }, 500);
  }
});
