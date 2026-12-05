// Shared MCP server construction (spec §5.2, §12.2). Used by the backend-mounted /mcp
// endpoint. Tool sets are namespaced AND engine-scoped: SQL tools only for agents bound
// to a Postgres workspace, Mongo tools only for MongoDB-bound agents. Visibility is not
// authorization — every call re-checks binding+policy inside the services (§4.3).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { checkRateLimit, LIMITS, openDb, resolveAgent, logQuery, VERSION, type AgentPublic } from "@querydeck/core";
import type { AgentWorkspace } from "@querydeck/types";
import { IdentifierSchema, SqlTextSchema, WorkspaceIdSchema } from "@querydeck/types/zod";
import { sqlTools } from "../tools/sql.js";
import { mongoTools } from "../tools/mongo.js";
import { getPermissions } from "../tools/permissions.js";

import { extractToken, toolGroups, type HeaderSource } from "./selection.js";

export { extractToken, toolGroups } from "./selection.js";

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

export function makeMcpServer(agent: AgentPublic, workspaces: AgentWorkspace[]): McpServer {
  const server = new McpServer({ name: "querydeck", version: VERSION });
  const ctx = { agent };
  const groups = toolGroups(workspaces);

  // Metadata tools do not reach the engine services, so they get their own rate-limit
  // bucket (engine ops are rate-limited inside the shared guard).
  const metaRateLimited = () => {
    if (checkRateLimit(`mcp-meta:${agent.id}`, LIMITS.RATE_LIMIT_PER_MIN)) return null;
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({
            error: "RATE_LIMITED",
            message: `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`,
          }),
        },
      ],
    };
  };

  server.registerTool(
    "querydeck_ping",
    {
      title: "QueryDeck ping",
      description: "Read-only health check. Returns agent id, bound workspaces and enabled engine tool groups.",
      inputSchema: z.object({}),
    },
    async () => {
      const limited = metaRateLimited();
      if (limited) return limited;
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              ok: true,
              service: "querydeck",
              agent: agent.id,
              workspaces: workspaces.length,
              tools: groups,
            }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "list_workspaces",
    {
      title: "List my workspaces",
      description: "Read-only. Lists bound workspaces as {id,name,engine}. No credentials exposed.",
      inputSchema: z.object({}),
    },
    async () => {
      const limited = metaRateLimited();
      if (limited) return limited;
      return { content: [{ type: "text" as const, text: JSON.stringify(workspaces) }] };
    },
  );

  server.registerTool(
    "get_permissions",
    {
      title: "Get effective permissions",
      description: "Returns this agent's bound workspaces, per-workspace policy, and server-side limits.",
      inputSchema: z.object({}),
    },
    async () => {
      const limited = metaRateLimited();
      if (limited) return limited;
      return { content: [{ type: "text" as const, text: getPermissions(ctx) }] };
    },
  );

  // --- SQL (namespaced) — only when the agent is bound to a Postgres workspace ---
  if (groups.sql) {
    server.registerTool(
      "sql_list_schemas",
      {
        title: "SQL list schemas",
        description: "Read-only. Lists schemas in a bound Postgres workspace.",
        inputSchema: z.object({ workspace: WorkspaceIdSchema }),
      },
      async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.list_schemas(ctx, args) }] }),
    );
    server.registerTool(
      "sql_list_tables",
      {
        title: "SQL list tables",
        description: "Read-only. Lists tables (policy-gated).",
        inputSchema: z.object({ workspace: WorkspaceIdSchema, schema: IdentifierSchema.optional() }),
      },
      async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.list_tables(ctx, args) }] }),
    );
    server.registerTool(
      "sql_describe_table",
      {
        title: "SQL describe table",
        description: "Read-only. Columns, indexes, constraints (policy-gated).",
        inputSchema: z.object({ workspace: WorkspaceIdSchema, schema: IdentifierSchema, table: IdentifierSchema }),
      },
      async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.describe_table(ctx, args) }] }),
    );
    server.registerTool(
      "sql_query",
      {
        title: "SQL query (read)",
        description:
          "Raw SQL. Classified by a real parser (fail-closed allowlist); writes require the structured tools.",
        inputSchema: z.object({ workspace: WorkspaceIdSchema, sql: SqlTextSchema }),
      },
      async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.query(ctx, args) }] }),
    );
    server.registerTool(
      "sql_insert_record",
      {
        title: "SQL insert record",
        description: "Structured insert (policy-gated).",
        inputSchema: z.object({
          workspace: WorkspaceIdSchema,
          schema: IdentifierSchema,
          table: IdentifierSchema,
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
          workspace: WorkspaceIdSchema,
          schema: IdentifierSchema,
          table: IdentifierSchema,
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
          workspace: WorkspaceIdSchema,
          schema: IdentifierSchema,
          table: IdentifierSchema,
          where: z.record(z.unknown()),
        }),
      },
      async (args) => ({ content: [{ type: "text" as const, text: await sqlTools.delete_record(ctx, args) }] }),
    );
  }

  // --- Mongo (namespaced) — only when the agent is bound to a MongoDB workspace ---
  if (groups.mongo) {
    server.registerTool(
      "mongo_list_databases",
      {
        title: "Mongo list databases",
        description: "Read-only (policy-gated).",
        inputSchema: z.object({ workspace: WorkspaceIdSchema }),
      },
      async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.list_databases(ctx, args) }] }),
    );
    server.registerTool(
      "mongo_list_collections",
      {
        title: "Mongo list collections",
        description: "Read-only (policy-gated).",
        inputSchema: z.object({ workspace: WorkspaceIdSchema, db: IdentifierSchema }),
      },
      async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.list_collections(ctx, args) }] }),
    );
    server.registerTool(
      "mongo_describe_collection",
      {
        title: "Mongo describe collection",
        description: "Read-only. Stats + indexes + sample (policy-gated).",
        inputSchema: z.object({ workspace: WorkspaceIdSchema, db: IdentifierSchema, collection: IdentifierSchema }),
      },
      async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.describe_collection(ctx, args) }] }),
    );
    server.registerTool(
      "mongo_find",
      {
        title: "Mongo find",
        description: "Read-only. Bounded limit. Structured JSON filter.",
        inputSchema: z.object({
          workspace: WorkspaceIdSchema,
          db: IdentifierSchema,
          collection: IdentifierSchema,
          filter: z.record(z.unknown()).optional(),
          projection: z.record(z.unknown()).optional(),
          sort: z.record(z.union([z.literal(1), z.literal(-1)])).optional(),
          limit: z.number().int().min(1).max(1000).optional(),
          skip: z.number().int().min(0).optional(),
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
          workspace: WorkspaceIdSchema,
          db: IdentifierSchema,
          collection: IdentifierSchema,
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
          workspace: WorkspaceIdSchema,
          db: IdentifierSchema,
          collection: IdentifierSchema,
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
          workspace: WorkspaceIdSchema,
          op: z.enum(["insert", "update", "delete"]),
          db: IdentifierSchema,
          collection: IdentifierSchema,
          filter: z.record(z.unknown()).optional(),
          document: z.unknown().optional(),
          update: z.unknown().optional(),
        }),
      },
      async (args) => ({ content: [{ type: "text" as const, text: await mongoTools.write(ctx, args) }] }),
    );
  }

  return server;
}
