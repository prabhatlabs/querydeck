# Client setup (MCP)

Two transports, same tokens + policy pipeline (spec §5.2).

## 1. Create the agent profile (QueryDeck UI or API)

Agents tab → New agent → choose workspaces → **copy the token immediately** (shown once).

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

## Revoke

Agents tab → Revoke. Takes effect immediately; further calls return 401 and are logged as blocked.
