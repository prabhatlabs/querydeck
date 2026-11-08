# Client setup (MCP)

Two transports, same tokens + policy pipeline (spec §5.2).

## 1. Create the agent profile (DBHub UI or API)

Agents tab → New agent → choose workspaces → **copy the token immediately** (shown once).

Or API:

```bash
curl -X POST http://127.0.0.1:3101/api/agents \
  -H 'Content-Type: application/json' \
  -d '{"name":"claude-code-main","workspaceIds":["<workspace-id>"]}'
# → {"agent": {...}, "token": "dbhub_..."}   # save the token
```

## 2a. Stdio (most MCP clients — Claude Code, Codex, OpenCode)

```json
{
  "mcpServers": {
    "dbhub": {
      "command": "npx",
      "args": ["-y", "dbhub-mcp"],
      "env": { "DBHUB_AGENT_TOKEN": "dbhub_..." }
    }
  }
}
```

Global install recommended for startup latency:

```bash
npm i -g dbhub-mcp   # or bun add -g
```

`dbhub-mcp` finds a running backend (`~/.dbhub/state.json`) or starts one headless.

## 2b. Streamable HTTP

```json
{
  "mcpServers": {
    "dbhub": {
      "url": "http://127.0.0.1:3101/mcp",
      "headers": { "x-dbhub-token": "dbhub_..." }
    }
  }
}
```

Clients must send `Accept: application/json, text/event-stream` (SDK requirement).

## Verify

Test any tool, then open **Query Log** in the UI — the entry shows the agent id, policy decision, and summary. `get_permissions` returns the agent's effective permissions.

## Revoke

Agents tab → Revoke. Takes effect immediately; further calls return 401 and are logged as blocked.
