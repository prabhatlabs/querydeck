QueryDeck runs locally with Bun — one backend on `127.0.0.1:3101` and a Vite frontend on `:5173` in development.

## Requirements

- Bun 1.x — it is the only package manager used by the repo
- PostgreSQL and/or MongoDB to connect to (Docker works fine)
- An MCP client if you plan to connect agents

## Run in development

```bash
bun install
bun run dev        # backend on http://127.0.0.1:3101
bun run dev:web    # frontend on http://127.0.0.1:5173 (second terminal)
```

`bun run dev:all` starts both. Vite proxies `/api`, `/mcp`, `/mcp-health` and `/health` to the backend, so the browser stays same-origin and session cookies work.

## Single-server mode

```bash
bun run build:app  # builds the web UI and copies it into apps/backend/public
bun run start:app  # serves API + MCP + UI on http://127.0.0.1:3101
```

Port and host can be overridden:

```bash
bun run start:app -p 3200 -h 0.0.0.0
```

## Environment variables

| Variable | Used for |
| --- | --- |
| `QUERYDECK_PORT` | Backend port (default `3101`) |
| `QUERYDECK_HOST` | Bind address (default `127.0.0.1`) |
| `QUERYDECK_DB_PATH` | App state database path (default `~/.querydeck/querydeck.db`) |
| `QUERYDECK_PASSPHRASE` | Key used to encrypt saved connection URIs at rest |
| `QUERYDECK_KEY_PATH` | App-managed encryption key file (default `~/.querydeck/key.json`) |
| `QUERYDECK_WEB_DIST` | Folder of the built UI served by the backend |
| `QUERYDECK_AGENT_TOKEN` | Agent token read by the stdio MCP shim (`querydeck-mcp`); `QUERYDECK_TOKEN` is accepted as a fallback |

## Try it with Docker

```bash
docker run -d --name querydeck-pg -e POSTGRES_USER=querydeck -e POSTGRES_PASSWORD=querydeck -e POSTGRES_DB=querydeck -p 5432:5432 postgres:16
docker run -d --name querydeck-mongo -p 27017:27017 mongo:7
```

Then create a workspace with `postgres://querydeck:querydeck@127.0.0.1:5432/querydeck`, or `mongodb://127.0.0.1:27017` for MongoDB.

## Checks

```bash
bun run typecheck
bun run build:web
bun test
```
