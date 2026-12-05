// Shared MCP server construction (spec §5.2, §12.2). Used by the backend-mounted /mcp
// endpoint and the stdio forwarding shim. Namespaced per engine; the full tool set is
// registered server-side but every call re-checks binding+policy inside the services
// (§4.3: tool visibility is not authorization).
import type { IncomingHttpHeaders } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { openDb, resolveAgent, logQuery, VERSION, type AgentPublic } from "@querydeck/core";
import { sqlTools } from "../tools/sql.js";
import { mongoTools } from "../tools/mongo.js";
import { getPermissions } from "../tools/permissions.js";

type HeaderSource = Headers | IncomingHttpHeaders;

export function extractToken(req: { headers?: HeaderSource }): string | null {
  const headers = req.headers;
  if (!headers) return null;
  const get = (name: string): string | null => {
    if (typeof (headers as Headers).get === "function") return (headers as Headers).get(name);
    const v = (headers as IncomingHttpHeaders)[name];
    if (typeof v === "string") return v;
    if (Array.isArray(v)) return v[0] ?? null;
    return null;
  };
  const direct = get("x-querydeck-token");
  if (direct) return direct;
  const auth = get("authorization");
  if (auth && /^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, "").trim() || null;
  return null;
}

export function getAgentFromRequest(req: { headers?: HeaderSource }): AgentPublic | null {
  const db = openDb();
  const token = extractToken(req);
  const agent = resolveAgent(db, token);
  if (!agent) {
    logQuery(db, {
      actor_type: "agent",
      actor_id: "unknown",
      workspace_id: null,
      operation: "mcp:auth",
      policy_decision: "blocked",
      status: "blocked",
      summary: "invalid_or_missing_token",
    });
  }
  return agent;
}

export function makeMcpServer(agent: AgentPublic): McpServer {
  const server = new McpServer({ name: "querydeck", version: VERSION });
  const ctx = { agent };

  server.registerTool(
    "querydeck_ping",
    {
      title: "QueryDeck ping",
      description: "Read-only health check. Returns agent id and bound workspace count.",
      inputSchema: z.object({}),
    },
    async () => ({
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({
            ok: true,
            service: "querydeck",
            agent: agent.id,
            workspaces: agent.workspaceIds.length,
          }),
        },
      ],
    }),
  );

  server.registerTool(
    "list_workspaces",
    {
      title: "List my workspaces",
      description: "Read-only. Lists workspaces this agent is bound to. No credentials exposed.",
      inputSchema: z.object({}),
    },
    async () => ({ content: [{ type: "text" as const, text: JSON.stringify(agent.workspaceIds) }] }),
  );

  server.registerTool(
    "get_permissions",
    {
      title: "Get effective permissions",
      description: "Returns this agent's bound workspaces, per-workspace policy, and server-side limits.",
      inputSchema: z.object({}),
    },
    async () => ({ content: [{ type: "text" as const, text: getPermissions(ctx) }] }),
  );

  // --- SQL (namespaced) ---
  server.registerTool(
    "sql_list_schemas",
    {
      title: "SQL list schemas",
      description: "Read-only. Lists schemas in a bound Postgres workspace.",
      inputSchema: z.object({ workspace: z.string() }),
    },
    async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.list_schemas(ctx, args) }] }),
  );
  server.registerTool(
    "sql_list_tables",
    {
      title: "SQL list tables",
      description: "Read-only. Lists tables (policy-gated).",
      inputSchema: z.object({ workspace: z.string(), schema: z.string().optional() }),
    },
    async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.list_tables(ctx, args) }] }),
  );
  server.registerTool(
    "sql_describe_table",
    {
      title: "SQL describe table",
      description: "Read-only. Columns, indexes, constraints (policy-gated).",
      inputSchema: z.object({ workspace: z.string(), schema: z.string(), table: z.string() }),
    },
    async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.describe_table(ctx, args) }] }),
  );
  server.registerTool(
    "sql_query",
    {
      title: "SQL query (read)",
      description: "Raw SQL. Classified by a real parser (fail-closed allowlist); writes require the structured tools.",
      inputSchema: z.object({ workspace: z.string(), sql: z.string() }),
    },
    async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.query(ctx, args) }] }),
  );
  server.registerTool(
    "sql_insert_record",
    {
      title: "SQL insert record",
      description: "Structured insert (policy-gated).",
      inputSchema: z.object({
        workspace: z.string(),
        schema: z.string(),
        table: z.string(),
        record: z.record(z.unknown()),
      }),
    },
    async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.insert_record(ctx, args) }] }),
  );
  server.registerTool(
    "sql_update_record",
    {
      title: "SQL update records",
      description: "Structured update with mandatory WHERE (policy-gated).",
      inputSchema: z.object({
        workspace: z.string(),
        schema: z.string(),
        table: z.string(),
        set: z.record(z.unknown()),
        where: z.record(z.unknown()),
      }),
    },
    async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.update_record(ctx, args) }] }),
  );
  server.registerTool(
    "sql_delete_record",
    {
      title: "SQL delete records",
      description: "Structured delete with mandatory WHERE (policy-gated).",
      inputSchema: z.object({
        workspace: z.string(),
        schema: z.string(),
        table: z.string(),
        where: z.record(z.unknown()),
      }),
    },
    async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.delete_record(ctx, args) }] }),
  );

  // --- Mongo (namespaced) ---
  server.registerTool(
    "mongo_list_databases",
    {
      title: "Mongo list databases",
      description: "Read-only (policy-gated).",
      inputSchema: z.object({ workspace: z.string() }),
    },
    async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.list_databases(ctx, args) }] }),
  );
  server.registerTool(
    "mongo_list_collections",
    {
      title: "Mongo list collections",
      description: "Read-only (policy-gated).",
      inputSchema: z.object({ workspace: z.string(), db: z.string() }),
    },
    async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.list_collections(ctx, args) }] }),
  );
  server.registerTool(
    "mongo_describe_collection",
    {
      title: "Mongo describe collection",
      description: "Read-only. Stats + indexes + sample (policy-gated).",
      inputSchema: z.object({ workspace: z.string(), db: z.string(), collection: z.string() }),
    },
    async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.describe_collection(ctx, args) }] }),
  );
  server.registerTool(
    "mongo_find",
    {
      title: "Mongo find",
      description: "Read-only. Bounded limit. Structured JSON filter.",
      inputSchema: z.object({
        workspace: z.string(),
        db: z.string(),
        collection: z.string(),
        filter: z.record(z.unknown()).optional(),
        projection: z.record(z.unknown()).optional(),
        sort: z.record(z.union([z.literal(1), z.literal(-1)])).optional(),
        limit: z.number().optional(),
        skip: z.number().optional(),
      }),
    },
    async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.find(ctx, args) }] }),
  );
  server.registerTool(
    "mongo_count",
    {
      title: "Mongo count",
      description: "Read-only (policy-gated).",
      inputSchema: z.object({
        workspace: z.string(),
        db: z.string(),
        collection: z.string(),
        filter: z.record(z.unknown()).optional(),
      }),
    },
    async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.count(ctx, args) }] }),
  );
  server.registerTool(
    "mongo_aggregate",
    {
      title: "Mongo aggregate",
      description: "Read-only. $out/$merge/$where/$function/$lookup-class stages blocked.",
      inputSchema: z.object({
        workspace: z.string(),
        db: z.string(),
        collection: z.string(),
        pipeline: z.array(z.record(z.unknown())).min(1),
      }),
    },
    async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.aggregate(ctx, args) }] }),
  );
  server.registerTool(
    "mongo_write",
    {
      title: "Mongo write",
      description: "Structured insert/update/delete (policy-gated; empty-filter update/delete refused).",
      inputSchema: z.object({
        workspace: z.string(),
        op: z.enum(["insert", "update", "delete"]),
        db: z.string(),
        collection: z.string(),
        filter: z.record(z.unknown()).optional(),
        document: z.unknown().optional(),
        update: z.unknown().optional(),
      }),
    },
    async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.write(ctx, args) }] }),
  );

  return server;
}
