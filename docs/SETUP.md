# Client setup (MCP)

Two transports, same tokens + policy pipeline (spec §5.2).

## 1. Create the agent profile (QueryDeck UI or API)

Agents tab → New agent → choose workspaces → copy the token (it stays revealable/copyable on the agent page; rotate it if it may have leaked).

Or API:

```bash
curl -X POST http://127.0.0.1:3101/api/agents \
  -H 'Content-Type: application/json' \
  -d '{"name":"claude-code-main","workspaceIds":["<workspace-id>"]}'
# → {"agent": {...}, "token": "querydeck_..."}   # save the token
```

## 2a. Stdio (most MCP clients — Claude Code, Codex, OpenCode)

```json
{
  "mcpServers": {
    "querydeck": {
      "command": "npx",
      "args": ["-y", "querydeck-mcp"],
      "env": { "QUERYDECK_AGENT_TOKEN": "querydeck_..." }
    }
  }
}
```

Global install recommended for startup latency:

```bash
npm i -g querydeck-mcp   # or bun add -g
```

`querydeck-mcp` finds a running backend (`~/.querydeck/state.json`) or starts one headless.

## 2b. Streamable HTTP

```json
{
  "mcpServers": {
    "querydeck": {
      "url": "http://127.0.0.1:3101/mcp",
      "headers": { "x-querydeck-token": "querydeck_..." }
    }
  }
}
```

Clients must send `Accept: application/json, text/event-stream` (SDK requirement).

## Verify

Test any tool, then open **Query Log** in the UI — the entry shows the agent id, policy decision, and summary. `get_permissions` returns the agent's effective permissions.

Tool visibility is engine-scoped: an agent bound only to Postgres workspaces sees `sql_*` tools, one bound only to MongoDB sees `mongo_*` tools, and both appear when both engines are bound. `list_workspaces` returns `{id,name,engine}` (never credentials). Tool visibility is not authorization — every call is re-checked against binding and policy server-side.

## Recommended agent workflow

1. Call `list_workspaces` and take the **`id`** field (canonical). The `name` is a label; an unambiguous bound name is also accepted.
2. Pass that id as `workspace` to every `sql_*` / `mongo_*` tool. A display name is accepted only when it matches exactly one of the agent's bound workspaces; ambiguous or unknown names fail with a message listing the available bound ids. If the agent is bound to exactly one workspace of the tool's engine, `workspace` can be omitted entirely.
3. Explore with `list_*` → `describe_*` → `find`/`query`. Use `filter`, `projection` and small `limit` values — only request fields the task needs.
4. `querydeck_help` returns the workflow and the enabled tool list; `querydeck_ping` returns the bound workspaces and engine groups.
5. When the user wants details on how to do anything in the QueryDeck web app, use the user-facing help tools: `list_help_topics`, `search_help` and `read_help_topic` (they serve the same Markdown help documentation as the in-app Help page).

Clients that support MCP server instructions receive this guidance automatically at connect time. Credential-like fields (passwords, recoverable passwords, tokens, secrets, Google subject ids) are redacted from **all** MCP tool results; the web UI and REST API still return full data to the local user.

## Revoke

Agents tab → Revoke. Takes effect immediately; further calls return 401 and are logged as blocked.
