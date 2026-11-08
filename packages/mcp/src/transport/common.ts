// Shared MCP server construction (spec §5.2, §12.2). Used by both HTTP and stdio paths.
// Namespaced per engine; full set registered server-side but each call re-checks binding+policy (§4.3).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { openDb, resolveAgent, logQuery, type AgentPublic } from "@dbhub/core";
import { sqlTools } from "../tools/sql.js";
import { mongoTools } from "../tools/mongo.js";
import { getPermissions } from "../tools/permissions.js";

export function extractToken(req: Request | any): string | null {
  const get = (h: string): string | null => {
    if (req.headers?.get) return req.headers.get(h);
    if (req.headers) return req.headers[h] ?? req.headers[h?.toLowerCase() as any] ?? null;
    return null;
  };
  return get("x-dbhub-token") ?? get("authorization")?.replace("Bearer ", "") ?? null;
}

export function getAgentFromRequest(req: Request | any): AgentPublic | null {
  const db = openDb();
  const token = extractToken(req);
  // Dev fallback for local spike: DBHUB_AGENT_TOKEN binds to a fixed profile (documented, off by default).
  if (!token && process.env.DBHUB_AGENT_TOKEN) {
    // Create ephemeral view from env bind — but no workspace bypass: must still be bound in DB.
    return null;
  }
  const agent = resolveAgent(db, token);
  if (!agent) {
    logQuery(db, { actor_type: "agent", actor_id: "unknown", workspace_id: null, operation: "mcp:auth", policy_decision: "blocked", status: "blocked", summary: "invalid_or_missing_token" });
  }
  return agent;
}

export function makeMcpServer(agent: AgentPublic, opts?: { http?: boolean }) {
  const server = new McpServer({ name: "dbhub", version: "1.0.0" });
  const ctx = { agent };

  server.registerTool("dbhub_ping", {
    title: "DBHub ping", description: "Read-only health check. Returns agent id and bound workspace count.",
    inputSchema: z.object({}),
  }, async () => ({ content: [{ type: "text" as const, text: JSON.stringify({ ok: true, service: "dbhub", agent: agent.id, workspaces: agent.workspaceIds.length }) }] }));

  server.registerTool("list_workspaces", {
    title: "List my workspaces", description: "Read-only. Lists workspaces this agent is bound to. No credentials exposed.",
    inputSchema: z.object({}),
  }, async () => ({ content: [{ type: "text" as const, text: JSON.stringify(agent.workspaceIds) }] }));

  server.registerTool("get_permissions", {
    title: "Get effective permissions", description: "Returns this agent's bound workspaces, per-workspace policy, and server-side limits.",
    inputSchema: z.object({}),
  }, async () => ({ content: [{ type: "text" as const, text: getPermissions(ctx) }] }));

  // --- SQL (namespaced) ---
  server.registerTool("sql_list_schemas", { title: "SQL list schemas", description: "Read-only. Lists schemas in a bound Postgres workspace.", inputSchema: z.object({ workspace: z.string() }) },
    async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.list_schemas(ctx, args) }] }));
  server.registerTool("sql_list_tables", { title: "SQL list tables", description: "Read-only. Lists tables.", inputSchema: z.object({ workspace: z.string(), schema: z.string().optional() }) },
    async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.list_tables(ctx, args) }] }));
  server.registerTool("sql_describe_table", { title: "SQL describe table", description: "Read-only. Columns, indexes, constraints.", inputSchema: z.object({ workspace: z.string(), schema: z.string(), table: z.string() }) },
    async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.describe_table(ctx, args) }] }));
  server.registerTool("sql_query", { title: "SQL query (read)", description: "Raw SQL. Classified by a real parser; writes require a write policy and go through structured tools.", inputSchema: z.object({ workspace: z.string(), sql: z.string() }) },
    async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.query(ctx, args) }] }));
  server.registerTool("sql_insert_record", { title: "SQL insert record", description: "Structured insert (policy-gated).", inputSchema: z.object({ workspace: z.string(), schema: z.string(), table: z.string(), record: z.record(z.unknown()) }) },
    async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.insert_record(ctx, args) }] }));
  server.registerTool("sql_update_record", { title: "SQL update records", description: "Structured update with mandatory WHERE (policy-gated).", inputSchema: z.object({ workspace: z.string(), schema: z.string(), table: z.string(), set: z.record(z.unknown()), where: z.record(z.unknown()) }) },
    async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.update_record(ctx, args) }] }));
  server.registerTool("sql_delete_record", { title: "SQL delete records", description: "Structured delete with mandatory WHERE (policy-gated).", inputSchema: z.object({ workspace: z.string(), schema: z.string(), table: z.string(), where: z.record(z.unknown()) }) },
    async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.delete_record(ctx, args) }] }));

  // --- Mongo (namespaced) ---
  server.registerTool("mongo_list_databases", { title: "Mongo list databases", description: "Read-only.", inputSchema: z.object({ workspace: z.string() }) },
    async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.list_databases(ctx, args) }] }));
  server.registerTool("mongo_list_collections", { title: "Mongo list collections", description: "Read-only.", inputSchema: z.object({ workspace: z.string(), db: z.string() }) },
    async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.list_collections(ctx, args) }] }));
  server.registerTool("mongo_describe_collection", { title: "Mongo describe collection", description: "Read-only. Stats + sample.", inputSchema: z.object({ workspace: z.string(), db: z.string(), collection: z.string() }) },
    async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.describe_collection(ctx, args) }] }));
  server.registerTool("mongo_find", { title: "Mongo find", description: "Read-only. Bounded limit. Structured JSON filter.", inputSchema: z.object({ workspace: z.string(), db: z.string(), collection: z.string(), filter: z.record(z.unknown()).optional(), projection: z.record(z.unknown()).optional(), sort: z.record(z.union([z.literal(1), z.literal(-1)])).optional(), limit: z.number().optional(), skip: z.number().optional() }) },
    async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.find(ctx, args) }] }));
  server.registerTool("mongo_count", { title: "Mongo count", description: "Read-only.", inputSchema: z.object({ workspace: z.string(), db: z.string(), collection: z.string(), filter: z.record(z.unknown()).optional() }) },
    async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.count(ctx, args) }] }));
  server.registerTool("mongo_aggregate", { title: "Mongo aggregate", description: "Read-only. $out/$merge/$where/$function blocked.", inputSchema: z.object({ workspace: z.string(), db: z.string(), collection: z.string(), pipeline: z.array(z.record(z.unknown())).min(1) }) },
    async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.aggregate(ctx, args) }] }));
  server.registerTool("mongo_write", { title: "Mongo write", description: "Structured insert/update/delete (policy-gated).", inputSchema: z.object({ workspace: z.string(), op: z.enum(["insert", "update", "delete"]), db: z.string(), collection: z.string(), filter: z.record(z.unknown()).optional(), document: z.unknown().optional(), update: z.unknown().optional() }) },
    async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.write(ctx, args) }] }));

  return server;
}
