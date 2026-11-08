// Streamable HTTP MCP — standalone entry (for `dbhub-mcp-http`). Raw node:http.
// The main backend also mounts /mcp (see apps/backend). Both use the same shared server.
import { createServer } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { openDb, logQuery } from "@dbhub/core";
import { makeMcpServer, getAgentFromRequest } from "./server-common.js";

const db = openDb();
const PORT = Number(process.env.DBHUB_PORT ?? 3101);

const httpServer = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/mcp-health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, endpoint: "/mcp" }));
    return;
  }
  if (req.method !== "POST" || req.url !== "/mcp") {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
    return;
  }

  const agent = getAgentFromRequest(req);
  const started = Date.now();
  let body: unknown = null;
  try {
    const chunks: Buffer[] = [];
    for await (const ch of req) chunks.push(ch as Buffer);
    body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch { /* SDK will reject bad JSON */ }

  const op = typeof (body as any)?.method === "string" ? `mcp:${(body as any).method}` : "mcp:post";
  if (!agent) {
    logQuery(db, { duration_ms: Date.now() - started, actor_type: "agent", actor_id: "unknown", workspace_id: null, operation: op, policy_decision: "blocked", status: "blocked", summary: "invalid_or_missing_token" });
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "unauthorized" }));
    return;
  }

  try {
    const server = makeMcpServer(agent, { http: true });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    await transport.handleRequest(req as any, res as any, body);
    logQuery(db, { duration_ms: Date.now() - started, actor_type: "agent", actor_id: agent.id, workspace_id: null, operation: op, policy_decision: "allowed", status: "success", summary: "mcp handled" });
  } catch (err: any) {
    logQuery(db, { duration_ms: Date.now() - started, actor_type: "agent", actor_id: agent.id, workspace_id: null, operation: op, policy_decision: "allowed", status: "failure", summary: String(err?.message ?? err).slice(0, 200) });
    if (!res.headersSent) { res.writeHead(500, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: "internal" })); }
  }
});

httpServer.listen(PORT, "127.0.0.1", () => console.log(JSON.stringify({ msg: "dbhub_mcp_listening", port: PORT })));
