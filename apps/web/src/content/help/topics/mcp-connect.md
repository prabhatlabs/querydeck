QueryDeck exposes an MCP server at `/mcp` (streamable HTTP) and ships a `querydeck-mcp` stdio shim. Both transports use the same agent token and the same policy pipeline.

## 1. Create the agent profile and copy the token

**Agents → New agent → choose workspaces → copy the token.** You can also reveal or copy it later from the agent page, or rotate it there.

Or with the API — all `/api/*` routes except `/api/auth/*` require the local session cookie, so sign in first:

```bash
curl -c cookies.txt -X POST http://127.0.0.1:3101/api/auth/login \
  -H 'Content-Type: application/json' -d '{"password":"<your password>"}'
curl -b cookies.txt -X POST http://127.0.0.1:3101/api/agents \
  -H 'Content-Type: application/json' \
  -d '{"name":"claude-code-main","workspaceIds":["<workspace-id>"]}'
# -> {"agent": {...}, "token": "querydeck_..."}
```

## 2a. Stdio (most MCP clients)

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

The shim also accepts `QUERYDECK_TOKEN` as a fallback. A global install (`npm i -g querydeck-mcp` or `bun add -g`) reduces startup latency. The shim finds a running backend through `~/.querydeck/state.json`, or starts one headless if none is running.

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

`/mcp` is authenticated with the agent token, not the browser session cookie. The token may be sent as `x-querydeck-token` or as `Authorization: Bearer querydeck_...`. Clients must send `Accept: application/json, text/event-stream` (an MCP SDK requirement).

## Verify

1. Call any tool from the client (for example `list_workspaces`).
2. Open **Query Log** in the UI — the entry shows the agent id, the policy decision and a summary.
3. `get_permissions` returns the agent's effective policy and limits; `querydeck_help` returns the workflow and enabled tool names.

## After changing an agent's workspaces

The MCP client fetches the tool list when it connects. If you bind a new workspace later (especially a new engine, e.g. adding a MongoDB workspace to a SQL-only agent), reload or reconnect the client before the new `sql_*` / `mongo_*` tools appear. `querydeck_ping` shows the server's current bound workspaces and enabled tool groups.

## Revoke

**Agents → (agent) → Revoke.** Takes effect immediately; further calls return `401` and are logged as blocked. **Reactivate** restores the same token.
