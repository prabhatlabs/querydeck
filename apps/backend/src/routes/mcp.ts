// Streamable HTTP MCP mounted in the running app (spec §5.2, §12.2).
import { Hono } from "hono";
import { mcpHealthHandler, mcpPostHandler, mcpMethodNotAllowedHandler } from "../controllers/mcp.controller.js";

export const mcpRoute = new Hono();

mcpRoute.get("/mcp-health", mcpHealthHandler);
mcpRoute.post("/mcp", mcpPostHandler);
mcpRoute.get("/mcp", mcpMethodNotAllowedHandler);
mcpRoute.delete("/mcp", mcpMethodNotAllowedHandler);
