An agent sees only the tools for the engines it is bound to. The client fetches this list when it connects: after binding a new workspace, reload or reconnect the MCP client before the new engine's tools appear (see Troubleshooting). Tool visibility is not authorization — binding, policy, limits and object rules are re-checked server-side on every call.

## The workspace argument

Every `sql_*` and `mongo_*` tool takes a `workspace` argument:

- Pass the **`id`** from `list_workspaces` (a UUID); this is the canonical reference. A display name is accepted only when it matches exactly one bound workspace of that engine.
- Omit `workspace` entirely when the agent has exactly one bound workspace of that engine.
- Ambiguous or unknown values fail with a message listing the available bound ids.

## Tool workflow

1. `list_workspaces` → take the `id` field.
2. `list_*` → `describe_*` → `find` / `query`, using filters, projections and small limits.
3. `get_permissions` to inspect effective policy and limits.
4. If a write is refused, the operation is not permitted — do not retry it differently. Use `request_elevation` when the policy envelope allows it.

## Meta tools (always registered)

| Tool | What it does |
| --- | --- |
| `querydeck_ping` | Health: agent id, bound workspaces, enabled tool groups |
| `list_workspaces` | Bound workspaces as `{ id, name, engine }` — never credentials |
| `get_permissions` | Effective per-workspace policy and enforced limits |
| `request_elevation` | Ask for a time-boxed grant within the policy envelope |
| `list_my_grants` | The agent's own active elevation grants |
| `list_saved_views` | Views shared with or created by this agent (optional `workspace` filter) |
| `run_saved_view` | Run a shared or owned view by `id` (or exact name) with parameters (data, never code) |
| `create_saved_view` | Create the agent's own view in a bound workspace (requires policy `controls.views.manage`) |
| `update_saved_view` | Edit a view the agent created (policy conformant, `controls.views.manage`) |
| `delete_saved_view` | Delete a view the agent created (`controls.views.manage`) |
| `querydeck_help` | Recommended workflow, workspace rule and enabled tool names |
| `list_help_topics` | For the user: lists the QueryDeck web app help sections and topics |
| `search_help` | For the user: searches the QueryDeck web app help docs with snippets |
| `read_help_topic` | For the user: returns one QueryDeck web app help topic as Markdown |

Saved views (`create_saved_view` / `update_saved_view`): PostgreSQL definitions hold `{ sql }` — one read-only SQL statement with named `:name` placeholders; MongoDB definitions hold `{ db, collection, pipeline }` — a non-empty JSON aggregation pipeline with `":name"` placeholders. Definitions must conform to the agent's current policy, and every run re-checks policy.

## SQL tools (PostgreSQL-bound agents)

| Tool | What it does |
| --- | --- |
| `sql_list_schemas` | Lists schemas (policy-gated) |
| `sql_list_tables` | Lists tables in a schema (policy-gated) |
| `sql_describe_table` | Columns, indexes and constraints |
| `sql_query` | Read query; truncated results return a `query_id` |
| `sql_resume` | Fetch the next page of a truncated result without re-running |
| `sql_insert_record` | Structured insert (requires the `insert` operation) |
| `sql_update_record` | Structured update with a mandatory `WHERE` |
| `sql_delete_record` | Structured delete with a mandatory `WHERE` |
| `sql_create_table` | Create a table (requires `ddl` + a matching `sql.ddlAllow` prefix) |
| `sql_drop_table` | Drop a table or view (DDL policy-gated) |
| `sql_add_column` / `sql_edit_column` / `sql_drop_column` | Column DDL (`ALTER TABLE`, DDL policy-gated) |
| `sql_create_index` / `sql_drop_index` | Index DDL (`CREATE [UNIQUE] INDEX`, `DROP INDEX`, DDL policy-gated) |
| `sql_truncate_table` | `TRUNCATE TABLE` (requires `ddlAllow`, `ddl` and `writes.truncate`) |
| `sql_rename_table` | `ALTER TABLE … RENAME TO` (DDL policy-gated) |
| `sql_create_schema` / `sql_drop_schema` | Schema DDL (DDL policy-gated; drop is empty-schema only) |
| `sql_create_view` | Create a view from one read-only SELECT (DDL policy-gated) |
| `sql_add_foreign_key` / `sql_drop_constraint` | Constraint DDL (DDL policy-gated) |

## MongoDB tools (MongoDB-bound agents)

| Tool | What it does |
| --- | --- |
| `mongo_list_databases` | Databases this agent may read |
| `mongo_list_collections` | Collections in a database |
| `mongo_describe_collection` | Sampled shape and indexes |
| `mongo_find` | Filtered, projected, sorted find |
| `mongo_count` | Count matching documents |
| `mongo_distinct` | Distinct values of a field |
| `mongo_aggregate` | Aggregation pipeline (stage rules apply) |
| `mongo_write` | Structured insert / update / delete |
| `mongo_explain` | Explain a find or aggregate (same validation as the read) |
| `mongo_create_collection` / `mongo_drop_collection` | Collection DDL (requires `insert` / `delete` and collection scope) |
| `mongo_create_index` / `mongo_drop_index` | Index admin (requires `mongo.admin.indexes`) |
| `mongo_drop_database` | Drop a database (requires `mongo.admin.dropDatabase`) |
| `mongo_rename_collection` | Rename a collection (requires `mongo.admin.renameCollection`) |

## Output safety

- **Redaction** — credential-like fields (passwords, recoverable passwords, tokens, secrets, Google subject ids) are removed from all tool results. The human UI and REST API still return full data to the local user.
- **Limits** — row/doc caps, byte caps, query timeout and per-minute rate limits are applied server-side; the agent cannot override them.
- **Rate limits** — the meta tools (`querydeck_ping`, `list_workspaces`, `get_permissions`, `request_elevation`, `list_my_grants`, `list_saved_views`, `run_saved_view`, `create_saved_view`, `update_saved_view`, `delete_saved_view`, `querydeck_help`, `list_help_topics`, `search_help` and `read_help_topic`) share a per-agent per-minute meta bucket; exceeded calls are logged as blocked. `run_saved_view` also runs through the saved-view/engine pipeline and its normal policy guard. Engine operations are rate-limited by the shared policy guard.
- **Audit** — every authenticated tool call (allowed, blocked or failed, including argument-validation and pre-engine workspace errors) is written exactly once to the Query Log. Unknown tools/methods remain protocol errors.
- **Structured errors** — failed tool calls return `{ error: "<stable code>", message: "..." }` JSON (for example `POLICY_DENIED`, `RATE_LIMITED`, `INVALID_ARGUMENTS`) instead of unstructured prose.
- **Help tools for the user** — `list_help_topics`, `search_help` and `read_help_topic` serve the same Markdown help documentation as the in-app Help page, for when the user wants details on how to do anything in the QueryDeck web app. They are documentation only, not database data.

