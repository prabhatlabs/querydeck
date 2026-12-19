// Shared MCP server construction (spec §5.2, §12.2). Used by the backend-mounted /mcp
// endpoint. Tool sets are namespaced AND engine-scoped: SQL tools only for agents bound
// to a Postgres workspace, Mongo tools only for MongoDB-bound agents. Visibility is not
// authorization — every call re-checks binding+policy inside the services (§4.3).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  checkRateLimit,
  LIMITS,
  resolveAgent,
  logQuery,
  resolveAgentWorkspaceRef,
  sanitizeAgentText,
  VERSION,
  QueryDeckError,
  errorMessage,
  type AgentPublic,
} from "@querydeck/core";
import type { AgentWorkspace, Engine } from "@querydeck/types";
import {
  IdentifierSchema,
  MongoCreateCollectionSchema,
  MongoCreateIndexSchema,
  MongoDropCollectionSchema,
  MongoDropDatabaseSchema,
  MongoDropIndexSchema,
  MongoExplainSchema,
  MongoRenameCollectionSchema,
  SavedViewDefinitionSchema,
  SavedViewParamSchema,
  SqlAddColumnSchema,
  SqlAddForeignKeySchema,
  SqlColumnNameSchema,
  SqlCreateIndexSchema,
  SqlCreateSchemaSchema,
  SqlCreateTableColumnSchema,
  SqlCreateViewSchema,
  SqlDataTypeSchema,
  SqlDefaultValueSchema,
  SqlDropColumnSchema,
  SqlDropConstraintSchema,
  SqlDropIndexSchema,
  SqlDropSchemaSchema,
  SqlDropTableSchema,
  SqlRenameTableSchema,
  SqlTextSchema,
  SqlTruncateSchema,
  WorkspaceRefSchema,
} from "@querydeck/types/zod";
import { db } from "../tools/context.js";
import { sqlTools } from "../tools/sql.js";
import { mongoTools } from "../tools/mongo.js";
import { elevationTools } from "../tools/elevation.js";
import { viewTools } from "../tools/views.js";
import { helpTools } from "../tools/help.js";
import { getPermissions } from "../tools/permissions.js";
import {
  HELP_TOOL_NAMES,
  MCP_INSTRUCTIONS,
  META_TOOL_NAMES,
  MONGO_TOOL_NAMES,
  SQL_TOOL_NAMES,
  WORKSPACE_ARG_DESCRIPTION,
} from "./instructions.js";
import { extractToken, toolGroups, type HeaderSource } from "./selection.js";

export { extractToken, toolGroups } from "./selection.js";

const wsHint = (description: string) => `${description} ${WORKSPACE_ARG_DESCRIPTION}`;

export function getAgentFromRequest(req: { headers?: HeaderSource }): AgentPublic | null {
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
  const server = new McpServer({ name: "querydeck", version: VERSION }, { instructions: MCP_INSTRUCTIONS });
  const ctx = { agent };
  const groups = toolGroups(workspaces);

  // One shaping point for EVERY tool result: credential-like fields never reach an
  // agent's context, while the engine services keep returning full data to humans.
  const respond = (raw: string) => ({ content: [{ type: "text" as const, text: sanitizeAgentText(raw) }] });

  // Ergonomics only. The resolved id still goes through guard* in every service.
  const resolveWorkspace = (args: { workspace?: string }, engine: Engine): string =>
    resolveAgentWorkspaceRef(db, ctx.agent.id, args.workspace, engine).id;

  // Meta tools bypass the engine services (and their withQueryLog), so they log
  // here directly: exactly one query_log row per call (success, blocked or
  // failure), mirroring withQueryLog semantics without a concurrency slot.
  const logMeta = async <T>(tool: string, fn: () => Promise<T>, workspaceId: string | null = null): Promise<T> => {
    const started = Date.now();
    try {
      const result = await fn();
      logQuery(db, {
        duration_ms: Date.now() - started,
        actor_type: "agent",
        actor_id: agent.id,
        workspace_id: workspaceId,
        operation: `mcp:${tool}`,
        policy_decision: "allowed",
        status: "success",
        summary: `${tool} ok`,
      });
      return result;
    } catch (err) {
      const blocked = err instanceof QueryDeckError && err.blocked;
      const message = errorMessage(err);
      logQuery(db, {
        duration_ms: Date.now() - started,
        actor_type: "agent",
        actor_id: agent.id,
        workspace_id: workspaceId,
        operation: `mcp:${tool}`,
        policy_decision: blocked ? "blocked" : "allowed",
        status: blocked ? "blocked" : "failure",
        summary: message.slice(0, 200),
        deny_reason: blocked ? message.slice(0, 500) : null,
        rule: err instanceof QueryDeckError ? err.code : null,
      });
      throw err;
    }
  };

  const logMetaBlocked = (tool: string, message: string, workspaceId: string | null = null): void => {
    logQuery(db, {
      duration_ms: 0,
      actor_type: "agent",
      actor_id: agent.id,
      workspace_id: workspaceId,
      operation: `mcp:${tool}`,
      policy_decision: "blocked",
      status: "blocked",
      summary: message.slice(0, 200),
      deny_reason: message.slice(0, 500),
      rule: "RATE_LIMITED",
    });
  };

  /** Approved-bound workspace id for a meta-call log row (the snapshot from server creation). */
  const boundWorkspaceId = (ref: string): string | null =>
    workspaces.find((w) => w.id === ref)?.id ??
    (workspaces.filter((w) => w.name.toLowerCase() === ref.toLowerCase()).length === 1
      ? workspaces.find((w) => w.name.toLowerCase() === ref.toLowerCase())!.id
      : null);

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
      description:
        "Read-only health check. Returns agent id, workspace count, bound workspaces {id,name,engine} and enabled engine tool groups.",
      inputSchema: z.object({}),
    },
    async () => {
      const limited = metaRateLimited();
      if (limited) {
        logMetaBlocked("querydeck_ping", `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`);
        return limited;
      }
      return logMeta("querydeck_ping", async () =>
        respond(
          JSON.stringify({
            ok: true,
            service: "querydeck",
            agent: agent.id,
            workspaces: workspaces.length,
            boundWorkspaces: workspaces,
            tools: groups,
          }),
        ),
      );
    },
  );

  server.registerTool(
    "list_workspaces",
    {
      title: "List my workspaces",
      description:
        "Read-only. Lists bound workspaces as {id,name,engine}. Use the `id` as `workspace` on sql_*/mongo_* tools; `name` is only a label. No credentials exposed.",
      inputSchema: z.object({}),
    },
    async () => {
      const limited = metaRateLimited();
      if (limited) {
        logMetaBlocked("list_workspaces", `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`);
        return limited;
      }
      return logMeta("list_workspaces", async () => respond(JSON.stringify(workspaces)));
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
      if (limited) {
        logMetaBlocked("get_permissions", `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`);
        return limited;
      }
      return logMeta("get_permissions", async () => respond(getPermissions(ctx)));
    },
  );

  server.registerTool(
    "request_elevation",
    {
      title: "Request elevated access",
      description:
        "Requests elevated access for a time-boxed window. Succeeds immediately when the agent's policy envelope covers the requested operations and scopes; otherwise it is refused. Grants expire automatically.",
      inputSchema: z.object({
        workspace: z.string().min(1),
        ops: z.array(z.string().min(1)).min(1).max(50),
        scopes: z
          .array(
            z.object({
              schema: z.string().optional(),
              table: z.string().optional(),
              db: z.string().optional(),
              collection: z.string().optional(),
            }),
          )
          .max(50)
          .optional(),
        reason: z.string().max(1000).optional(),
        ttlSeconds: z.number().int().min(30).max(86_400).optional(),
      }),
    },
    async (args) => {
      const limited = metaRateLimited();
      if (limited) {
        logMetaBlocked(
          "request_elevation",
          `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`,
        );
        return limited;
      }
      return logMeta(
        "request_elevation",
        async () => respond(await elevationTools.request_elevation(ctx, args)),
        boundWorkspaceId(args.workspace),
      );
    },
  );

  server.registerTool(
    "list_my_grants",
    {
      title: "List my elevation grants",
      description: "Read-only. Returns this agent's active elevation grants and when they expire.",
      inputSchema: z.object({}),
    },
    async () => {
      const limited = metaRateLimited();
      if (limited) {
        logMetaBlocked("list_my_grants", `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`);
        return limited;
      }
      return logMeta("list_my_grants", async () => respond(await elevationTools.list_my_grants(ctx)));
    },
  );

  server.registerTool(
    "list_saved_views",
    {
      title: "List saved approved views",
      description:
        "Read-only. Lists views shared with or created by this agent (parameterized, pre-approved queries). Optional `workspace` filters to one bound workspace.",
      inputSchema: z.object({
        workspace: WorkspaceRefSchema,
      }),
    },
    async (args) => {
      const limited = metaRateLimited();
      if (limited) {
        logMetaBlocked("list_saved_views", `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`);
        return limited;
      }
      return logMeta(
        "list_saved_views",
        async () => respond(await viewTools.list_saved_views(ctx, args)),
        args.workspace ? boundWorkspaceId(args.workspace) : null,
      );
    },
  );

  server.registerTool(
    "run_saved_view",
    {
      title: "Run a saved approved view",
      description:
        "Runs a view shared with or created by this agent. Parameters are data, never code; policy is re-checked.",
      inputSchema: z.object({
        view: z.string().min(1),
        workspace: WorkspaceRefSchema,
        params: z.record(z.unknown()).optional(),
      }),
    },
    async (args) => respond(await viewTools.run_saved_view(ctx, args)),
  );

  server.registerTool(
    "create_saved_view",
    {
      title: "Create a saved view",
      description:
        'Creates a saved view in a bound workspace for this agent. Requires the workspace policy to allow view management, and the definition must conform to the agent\'s current policy. PostgreSQL definition: { sql } — one read-only SQL statement with named :name placeholders (bound as positional parameters internally). MongoDB definition: { db, collection, pipeline } — a non-empty JSON aggregation pipeline; cross-collection stages are policy-checked.',
      inputSchema: z.object({
        workspace: WorkspaceRefSchema,
        name: z.string().min(1).max(100),
        description: z.string().max(1000).optional(),
        definition: SavedViewDefinitionSchema,
        params: z.array(SavedViewParamSchema).max(50).optional(),
      }),
    },
    async (args) => {
      const limited = metaRateLimited();
      if (limited) {
        logMetaBlocked(
          "create_saved_view",
          `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`,
        );
        return limited;
      }
      return logMeta(
        "create_saved_view",
        async () => respond(await viewTools.create_saved_view(ctx, args)),
        args.workspace ? boundWorkspaceId(args.workspace) : null,
      );
    },
  );

  server.registerTool(
    "update_saved_view",
    {
      title: "Update a saved view",
      description:
        "Updates a saved view created by this agent. Requires the workspace policy to allow view management, and the updated definition must conform to the agent's current policy. Uses the engine-specific definition shape: { sql } for PostgreSQL or { db, collection, pipeline } for MongoDB.",
      inputSchema: z.object({
        view: z.string().min(1),
        workspace: WorkspaceRefSchema,
        name: z.string().min(1).max(100).optional(),
        description: z.string().max(1000).nullable().optional(),
        definition: SavedViewDefinitionSchema.optional(),
        params: z.array(SavedViewParamSchema).max(50).optional(),
      }),
    },
    async (args) => {
      const limited = metaRateLimited();
      if (limited) {
        logMetaBlocked(
          "update_saved_view",
          `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`,
        );
        return limited;
      }
      return logMeta(
        "update_saved_view",
        async () => respond(await viewTools.update_saved_view(ctx, args)),
        args.workspace ? boundWorkspaceId(args.workspace) : null,
      );
    },
  );

  server.registerTool(
    "delete_saved_view",
    {
      title: "Delete a saved view",
      description:
        "Deletes a saved view created by this agent. Requires the workspace policy to allow view management.",
      inputSchema: z.object({
        view: z.string().min(1),
        workspace: WorkspaceRefSchema,
      }),
    },
    async (args) => {
      const limited = metaRateLimited();
      if (limited) {
        logMetaBlocked(
          "delete_saved_view",
          `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`,
        );
        return limited;
      }
      return logMeta(
        "delete_saved_view",
        async () => respond(await viewTools.delete_saved_view(ctx, args)),
        args.workspace ? boundWorkspaceId(args.workspace) : null,
      );
    },
  );

  server.registerTool(
    "querydeck_help",
    {
      title: "QueryDeck help",
      description:
        "Read-only. Returns the recommended workflow, workspace rule and available tool names. For user-facing QueryDeck web app documentation, use list_help_topics, search_help and read_help_topic.",
      inputSchema: z.object({}),
    },
    async () => {
      const limited = metaRateLimited();
      if (limited) {
        logMetaBlocked("querydeck_help", `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`);
        return limited;
      }
      return logMeta("querydeck_help", async () =>
        respond(
          JSON.stringify({
            workflow: [
              "1. list_workspaces → take the `id` (not the name)",
              "2. list_* → describe_* → find/query, with filters, projections and small limits",
              "3. get_permissions to inspect effective policy and limits",
            ],
            workspace: WORKSPACE_ARG_DESCRIPTION,
            toolGroups: groups,
            // Registration order, matching tools/list exactly.
            tools: [
              "querydeck_ping",
              "list_workspaces",
              "get_permissions",
              ...META_TOOL_NAMES,
              "querydeck_help",
              ...HELP_TOOL_NAMES,
              ...(groups.sql ? SQL_TOOL_NAMES : []),
              ...(groups.mongo ? MONGO_TOOL_NAMES : []),
            ],
            note: "Tool visibility is engine-scoped; policy is enforced server-side on every call. The help tools expose QueryDeck web app documentation for the user.",
          }),
        ),
      );
    },
  );

  server.registerTool(
    "list_help_topics",
    {
      title: "List QueryDeck web app help topics (for the user)",
      description:
        "For the user. Lists the in-app QueryDeck web app help documentation (sections and topics) covering how to do things in the QueryDeck web app — workspaces, data browsing, saved views, agents, policies, MCP setup, query log and settings. Use when the user wants details on how to use QueryDeck; not for database contents.",
      inputSchema: z.object({}),
    },
    async () => {
      const limited = metaRateLimited();
      if (limited) {
        logMetaBlocked("list_help_topics", `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`);
        return limited;
      }
      return logMeta("list_help_topics", async () => respond(helpTools.list_help_topics()));
    },
  );

  server.registerTool(
    "search_help",
    {
      title: "Search QueryDeck web app help (for the user)",
      description:
        "For the user. Searches the in-app QueryDeck web app help documentation (the same content as the Help page) when the user wants details on how to do anything in the QueryDeck web app. Returns matching topics with snippets; call read_help_topic for the full Markdown.",
      inputSchema: z.object({
        query: z.string().min(1).max(200),
        limit: z.number().int().min(1).max(50).optional(),
      }),
    },
    async (args) => {
      const limited = metaRateLimited();
      if (limited) {
        logMetaBlocked("search_help", `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`);
        return limited;
      }
      return logMeta("search_help", async () => respond(helpTools.search_help(args)));
    },
  );

  server.registerTool(
    "read_help_topic",
    {
      title: "Read a QueryDeck web app help topic (for the user)",
      description:
        "For the user. Returns one QueryDeck web app help topic as Markdown (the same content as the Help page) when the user wants details on how to do anything in the QueryDeck web app. Pass a ref from list_help_topics/search_help (sectionId/topicId), a unique topic id, or a sectionId/topicId path like getting-started/overview.",
      inputSchema: z.object({
        topic: z.string().min(1).max(200),
      }),
    },
    async (args) => {
      const limited = metaRateLimited();
      if (limited) {
        logMetaBlocked("read_help_topic", `rate limit exceeded (${LIMITS.RATE_LIMIT_PER_MIN}/minute) — retry shortly`);
        return limited;
      }
      return logMeta("read_help_topic", async () => respond(helpTools.read_help_topic(args)));
    },
  );

  // --- SQL (namespaced) — only when the agent is bound to a Postgres workspace ---
  if (groups.sql) {
    server.registerTool(
      "sql_list_schemas",
      {
        title: "SQL list schemas",
        description: wsHint("Read-only. Lists schemas in a bound Postgres workspace."),
        inputSchema: z.object({ workspace: WorkspaceRefSchema }),
      },
      async (args) =>
        respond(await sqlTools.list_schemas(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_list_tables",
      {
        title: "SQL list tables",
        description: wsHint("Read-only. Lists tables (policy-gated)."),
        inputSchema: z.object({ workspace: WorkspaceRefSchema, schema: IdentifierSchema.optional() }),
      },
      async (args) =>
        respond(await sqlTools.list_tables(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_describe_table",
      {
        title: "SQL describe table",
        description: wsHint("Read-only. Columns, indexes, constraints (policy-gated)."),
        inputSchema: z.object({
          workspace: WorkspaceRefSchema,
          schema: IdentifierSchema,
          table: IdentifierSchema,
        }),
      },
      async (args) =>
        respond(await sqlTools.describe_table(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_query",
      {
        title: "SQL query (read)",
        description: wsHint(
          "Raw SQL, read-only. Classified by a real parser (fail-closed allowlist); writes require the structured tools.",
        ),
        inputSchema: z.object({
          workspace: WorkspaceRefSchema,
          sql: SqlTextSchema,
          params: z.array(z.unknown()).max(500).optional(),
        }),
      },
      async (args) => respond(await sqlTools.query(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_resume",
      {
        title: "SQL resume truncated result",
        description: "Fetch the next page of a truncated SQL result by query_id. Does not re-run the query.",
        inputSchema: z.object({
          workspace: WorkspaceRefSchema,
          queryId: z.string().min(1).max(200),
          offset: z.number().int().min(0).optional(),
          limit: z.number().int().min(1).max(10_000).optional(),
        }),
      },
      async (args) => respond(await sqlTools.resume(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_insert_record",
      {
        title: "SQL insert record",
        description: wsHint("Structured insert (policy-gated)."),
        inputSchema: z.object({
          workspace: WorkspaceRefSchema,
          schema: IdentifierSchema,
          table: IdentifierSchema,
          record: z.record(z.unknown()),
        }),
      },
      async (args) =>
        respond(await sqlTools.insert_record(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_update_record",
      {
        title: "SQL update records",
        description: wsHint("Structured update with mandatory WHERE (policy-gated)."),
        inputSchema: z.object({
          workspace: WorkspaceRefSchema,
          schema: IdentifierSchema,
          table: IdentifierSchema,
          set: z.record(z.unknown()),
          where: z.record(z.unknown()),
        }),
      },
      async (args) =>
        respond(await sqlTools.update_record(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_delete_record",
      {
        title: "SQL delete records",
        description: wsHint("Structured delete with mandatory WHERE (policy-gated)."),
        inputSchema: z.object({
          workspace: WorkspaceRefSchema,
          schema: IdentifierSchema,
          table: IdentifierSchema,
          where: z.record(z.unknown()),
        }),
      },
      async (args) =>
        respond(await sqlTools.delete_record(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    const sqlDdlInput = <T extends z.ZodRawShape>(schema: z.ZodObject<T>) =>
      schema.extend({ workspace: WorkspaceRefSchema });
    const sqlEditColumnInput = z.object({
      workspace: WorkspaceRefSchema,
      schema: IdentifierSchema,
      table: IdentifierSchema,
      from: z.string().min(1),
      to: SqlColumnNameSchema.optional(),
      dataType: SqlDataTypeSchema.optional(),
      nullable: z.boolean().optional(),
      defaultValue: SqlDefaultValueSchema.optional(),
    });
    const sqlCreateTableInput = z
      .object({
        workspace: WorkspaceRefSchema,
        schema: IdentifierSchema,
        table: SqlColumnNameSchema,
        columns: z.array(SqlCreateTableColumnSchema).min(1).max(100),
      })
      .refine((value) => new Set(value.columns.map((column) => column.name)).size === value.columns.length, {
        message: "column names must be unique",
        path: ["columns"],
      });
    server.registerTool(
      "sql_create_table",
      {
        title: "SQL create table",
        description: wsHint("DDL (policy-gated by the ddl allowlist and ddl operation)."),
        inputSchema: sqlCreateTableInput,
      },
      async (args) =>
        respond(await sqlTools.create_table(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_drop_table",
      {
        title: "SQL drop table",
        description: wsHint("DDL (policy-gated by the ddl allowlist and ddl operation)."),
        inputSchema: sqlDdlInput(SqlDropTableSchema),
      },
      async (args) =>
        respond(await sqlTools.drop_table(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_add_column",
      {
        title: "SQL add column",
        description: wsHint("DDL (policy-gated by the ddl allowlist and ddl operation)."),
        inputSchema: sqlDdlInput(SqlAddColumnSchema),
      },
      async (args) =>
        respond(await sqlTools.add_column(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_edit_column",
      {
        title: "SQL edit column",
        description: wsHint("DDL (policy-gated by the ddl allowlist and ddl operation)."),
        inputSchema: sqlEditColumnInput,
      },
      async (args) =>
        respond(await sqlTools.edit_column(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_drop_column",
      {
        title: "SQL drop column",
        description: wsHint("DDL (policy-gated by the ddl allowlist and ddl operation)."),
        inputSchema: sqlDdlInput(SqlDropColumnSchema),
      },
      async (args) =>
        respond(await sqlTools.drop_column(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_create_index",
      {
        title: "SQL create index",
        description: wsHint("DDL (policy-gated by the ddl allowlist and ddl operation)."),
        inputSchema: sqlDdlInput(SqlCreateIndexSchema),
      },
      async (args) =>
        respond(await sqlTools.create_index(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_drop_index",
      {
        title: "SQL drop index",
        description: wsHint("DDL (policy-gated by the ddl allowlist and ddl operation)."),
        inputSchema: sqlDdlInput(SqlDropIndexSchema),
      },
      async (args) =>
        respond(await sqlTools.drop_index(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_truncate_table",
      {
        title: "SQL truncate table",
        description: wsHint("DDL (policy-gated by ddlAllow, ddl operation and writes.truncate)."),
        inputSchema: sqlDdlInput(SqlTruncateSchema),
      },
      async (args) =>
        respond(await sqlTools.truncate_table(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_rename_table",
      {
        title: "SQL rename table",
        description: wsHint("DDL (policy-gated by the ddl allowlist and ddl operation)."),
        inputSchema: sqlDdlInput(SqlRenameTableSchema),
      },
      async (args) =>
        respond(await sqlTools.rename_table(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_create_schema",
      {
        title: "SQL create schema",
        description: wsHint("DDL (policy-gated by the ddl allowlist, ddl operation and schema scope)."),
        inputSchema: sqlDdlInput(SqlCreateSchemaSchema),
      },
      async (args) =>
        respond(await sqlTools.create_schema(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_drop_schema",
      {
        title: "SQL drop schema",
        description: wsHint("DDL (policy-gated by the ddl allowlist, ddl operation and schema scope). Drops empty schemas only."),
        inputSchema: sqlDdlInput(SqlDropSchemaSchema),
      },
      async (args) =>
        respond(await sqlTools.drop_schema(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_create_view",
      {
        title: "SQL create view",
        description: wsHint("DDL from a single read-only SELECT (policy-gated by the ddl allowlist and ddl operation)."),
        inputSchema: sqlDdlInput(SqlCreateViewSchema),
      },
      async (args) =>
        respond(await sqlTools.create_view(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_add_foreign_key",
      {
        title: "SQL add foreign key",
        description: wsHint("DDL (policy-gated by the ddl allowlist and ddl operation)."),
        inputSchema: sqlDdlInput(SqlAddForeignKeySchema),
      },
      async (args) =>
        respond(await sqlTools.add_foreign_key(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
    server.registerTool(
      "sql_drop_constraint",
      {
        title: "SQL drop constraint",
        description: wsHint("DDL (policy-gated by the ddl allowlist and ddl operation)."),
        inputSchema: sqlDdlInput(SqlDropConstraintSchema),
      },
      async (args) =>
        respond(await sqlTools.drop_constraint(ctx, { ...args, workspace: resolveWorkspace(args, "postgres") })),
    );
  }

  // --- Mongo (namespaced) — only when the agent is bound to a MongoDB workspace ---
  if (groups.mongo) {
    server.registerTool(
      "mongo_list_databases",
      {
        title: "Mongo list databases",
        description: wsHint("Read-only (policy-gated). Lists databases this agent may read."),
        inputSchema: z.object({ workspace: WorkspaceRefSchema }),
      },
      async (args) =>
        respond(await mongoTools.list_databases(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
    server.registerTool(
      "mongo_list_collections",
      {
        title: "Mongo list collections",
        description: wsHint("Read-only (policy-gated). Lists collections this agent may read."),
        inputSchema: z.object({ workspace: WorkspaceRefSchema, db: IdentifierSchema }),
      },
      async (args) =>
        respond(await mongoTools.list_collections(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
    server.registerTool(
      "mongo_describe_collection",
      {
        title: "Mongo describe collection",
        description: wsHint("Read-only. Stats + indexes + sample (policy-gated)."),
        inputSchema: z.object({
          workspace: WorkspaceRefSchema,
          db: IdentifierSchema,
          collection: IdentifierSchema,
        }),
      },
      async (args) =>
        respond(await mongoTools.describe_collection(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
    server.registerTool(
      "mongo_find",
      {
        title: "Mongo find",
        description: wsHint(
          "Read-only. Structured JSON filter, bounded limit. Use `projection` to request only the fields you need.",
        ),
        inputSchema: z.object({
          workspace: WorkspaceRefSchema,
          db: IdentifierSchema,
          collection: IdentifierSchema,
          filter: z.record(z.unknown()).optional(),
          projection: z.record(z.unknown()).optional(),
          sort: z.record(z.union([z.literal(1), z.literal(-1)])).optional(),
          hint: z.record(z.union([z.literal(1), z.literal(-1)])).optional(),
          limit: z.number().int().min(1).max(1000).optional(),
          skip: z.number().int().min(0).optional(),
        }),
      },
      async (args) => respond(await mongoTools.find(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
    server.registerTool(
      "mongo_count",
      {
        title: "Mongo count",
        description: wsHint("Read-only (policy-gated)."),
        inputSchema: z.object({
          workspace: WorkspaceRefSchema,
          db: IdentifierSchema,
          collection: IdentifierSchema,
          filter: z.record(z.unknown()).optional(),
          estimated: z.boolean().optional(),
        }),
      },
      async (args) => respond(await mongoTools.count(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
    server.registerTool(
      "mongo_distinct",
      {
        title: "Mongo distinct",
        description: wsHint("Read-only (policy-gated, distinct toggle)."),
        inputSchema: z.object({
          workspace: WorkspaceRefSchema,
          db: IdentifierSchema,
          collection: IdentifierSchema,
          field: z.string().min(1).max(256),
          filter: z.record(z.unknown()).optional(),
        }),
      },
      async (args) =>
        respond(await mongoTools.distinct(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
    server.registerTool(
      "mongo_aggregate",
      {
        title: "Mongo aggregate",
        description: wsHint("Read-only. $out/$merge/$where/$function/$lookup-class stages blocked."),
        inputSchema: z.object({
          workspace: WorkspaceRefSchema,
          db: IdentifierSchema,
          collection: IdentifierSchema,
          pipeline: z.array(z.record(z.unknown())).min(1),
        }),
      },
      async (args) =>
        respond(await mongoTools.aggregate(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
    server.registerTool(
      "mongo_write",
      {
        title: "Mongo write",
        description: wsHint("Structured insert/update/delete (policy-gated; empty-filter update/delete refused)."),
        inputSchema: z.object({
          workspace: WorkspaceRefSchema,
          op: z.enum(["insert", "update", "delete"]),
          db: IdentifierSchema,
          collection: IdentifierSchema,
          filter: z.record(z.unknown()).optional(),
          document: z.unknown().optional(),
          update: z.unknown().optional(),
        }),
      },
      async (args) => respond(await mongoTools.write(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
    const mongoInput = <T extends z.ZodRawShape>(schema: z.ZodObject<T>) =>
      schema.extend({ workspace: WorkspaceRefSchema });
    server.registerTool(
      "mongo_explain",
      {
        title: "Mongo explain",
        description: wsHint("Explain a find or aggregate with the same policy validation as the read."),
        inputSchema: mongoInput(MongoExplainSchema),
      },
      async (args) => respond(await mongoTools.explain(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
    server.registerTool(
      "mongo_create_collection",
      {
        title: "Mongo create collection",
        description: wsHint("Collection DDL (policy-gated by the insert operation and collection scope)."),
        inputSchema: mongoInput(MongoCreateCollectionSchema),
      },
      async (args) =>
        respond(await mongoTools.create_collection(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
    server.registerTool(
      "mongo_drop_collection",
      {
        title: "Mongo drop collection",
        description: wsHint("Collection DDL (policy-gated by the delete operation and collection scope)."),
        inputSchema: mongoInput(MongoDropCollectionSchema),
      },
      async (args) =>
        respond(await mongoTools.drop_collection(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
    server.registerTool(
      "mongo_create_index",
      {
        title: "Mongo create index",
        description: wsHint("Admin (policy-gated by mongo.admin.indexes and collection scope)."),
        inputSchema: mongoInput(MongoCreateIndexSchema),
      },
      async (args) =>
        respond(await mongoTools.create_index(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
    server.registerTool(
      "mongo_drop_index",
      {
        title: "Mongo drop index",
        description: wsHint("Admin (policy-gated by mongo.admin.indexes and collection scope)."),
        inputSchema: mongoInput(MongoDropIndexSchema),
      },
      async (args) =>
        respond(await mongoTools.drop_index(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
    server.registerTool(
      "mongo_drop_database",
      {
        title: "Mongo drop database",
        description: wsHint("Admin (policy-gated by mongo.admin.dropDatabase and database scope)."),
        inputSchema: mongoInput(MongoDropDatabaseSchema),
      },
      async (args) =>
        respond(await mongoTools.drop_database(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
    server.registerTool(
      "mongo_rename_collection",
      {
        title: "Mongo rename collection",
        description: wsHint("Admin (policy-gated by mongo.admin.renameCollection and collection scope)."),
        inputSchema: mongoInput(MongoRenameCollectionSchema),
      },
      async (args) =>
        respond(await mongoTools.rename_collection(ctx, { ...args, workspace: resolveWorkspace(args, "mongodb") })),
    );
  }

  return server;
}
