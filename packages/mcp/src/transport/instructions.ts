// Shared MCP guidance. Exported as constants so tool registration and tests cannot drift.
export const WORKSPACE_ARG_DESCRIPTION =
  "Bound workspace id from list_workspaces (UUID, NOT the display name). A name is accepted only when unambiguous. Omit when exactly one bound workspace of this tool's engine exists.";

/** Compact version appended to engine tool descriptions (keeps tools/list small). */
export const WORKSPACE_ARG_TOOL_HINT =
  "Workspace UUID from list_workspaces (name only if unambiguous); omit when one workspace of this engine is bound.";

export const SQL_TOOL_NAMES = [
  "sql_list_schemas",
  "sql_list_tables",
  "sql_describe_table",
  "sql_query",
  "sql_resume",
  "sql_insert_record",
  "sql_update_record",
  "sql_delete_record",
  "sql_create_table",
  "sql_drop_table",
  "sql_add_column",
  "sql_edit_column",
  "sql_drop_column",
  "sql_create_index",
  "sql_drop_index",
  "sql_truncate_table",
  "sql_rename_table",
  "sql_create_schema",
  "sql_drop_schema",
  "sql_create_view",
  "sql_add_foreign_key",
  "sql_drop_constraint",
] as const;

export const MONGO_TOOL_NAMES = [
  "mongo_list_databases",
  "mongo_list_collections",
  "mongo_describe_collection",
  "mongo_find",
  "mongo_count",
  "mongo_distinct",
  "mongo_aggregate",
  "mongo_write",
  "mongo_explain",
  "mongo_create_collection",
  "mongo_drop_collection",
  "mongo_create_index",
  "mongo_drop_index",
  "mongo_drop_database",
  "mongo_rename_collection",
] as const;

export const META_TOOL_NAMES = [
  "request_elevation",
  "list_my_grants",
  "list_saved_views",
  "run_saved_view",
  "create_saved_view",
  "update_saved_view",
  "delete_saved_view",
] as const;

export const HELP_TOOL_NAMES = ["list_help_topics", "search_help", "read_help_topic"] as const;

/** Injected into clients' system prompts at MCP initialization (most clients support it). */
export const MCP_INSTRUCTIONS = [
  "QueryDeck is read-only by default; writes require an explicit per-workspace policy grant.",
  "Workflow: call list_workspaces first, then pass its `id` field as `workspace` to sql_*/mongo_* tools. The `name` is only a label.",
  "Explore with list_* → describe_* → find/query. Use filters, projections and small limits; only request fields you need.",
  "Omit `workspace` only when exactly one bound workspace of the tool's engine exists (Postgres for sql_*, MongoDB for mongo_*). With several, pass the id explicitly.",
  "Tool visibility is engine-scoped; it is not authorization. Policy, limits and binding are re-checked server-side on every call.",
  "Credential-like fields (passwords, recoverable passwords, tokens, secrets, Google subject ids) are redacted from all tool results.",
  "Use get_permissions for effective policy and limits, and querydeck_help for the available tool list.",
  "The help tools (list_help_topics, search_help, read_help_topic) expose the QueryDeck web app's in-app help documentation for the user — call them when the user wants details on how to do anything in the QueryDeck web app (workspaces, data browsing, saved views, agents, policies, MCP setup, query log, settings). They are documentation for the user, not database data.",
  "Writes are governed by the policy alone: if a write is refused, the operation is not permitted for you — do not retry it differently.",
  "Some policies pre-authorize elevated operations for a limited window: request_elevation grants them immediately when they fit the policy envelope, and the grant expires on its own. list_my_grants shows what is currently elevated.",
  "list_saved_views exposes parameterized pre-approved queries shared with you or created by you; run_saved_view executes them (policy is re-checked on every run).",
  "create_saved_view / update_saved_view / delete_saved_view manage your own views only when the workspace policy enables view management; definitions must conform to your current policy.",
].join("\n");
