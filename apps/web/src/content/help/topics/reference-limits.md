## Hard ceilings

These are server-side caps. An agent policy can only lower them — the effective limit is the smaller of the two.

| Limit | Value |
| --- | --- |
| Max rows / documents per result | 1,000 |
| Max result payload | 5 MB |
| Query timeout | 30 seconds |
| Max page size | 500 |
| Rate limit | 120 operations per minute per actor |
| Max concurrent operations per agent | 4 |
| Max estimated query cost | 1,000,000 |
| Max aggregation pipeline stages | 200 |
| Max JSON depth | 64 |
| Result resume page lifetime | 15 minutes |
| Max rows in a stored result page | 10,000 |

## Environment variables

| Variable | Default | Used for |
| --- | --- | --- |
| `QUERYDECK_PORT` | `3101` | Backend port |
| `QUERYDECK_HOST` | `127.0.0.1` | Bind address |
| `QUERYDECK_DB_PATH` | `~/.querydeck/querydeck.db` | App state database (workspaces, agents, views, logs) |
| `QUERYDECK_PASSPHRASE` | — | Key source for encrypting saved connection URIs at rest |
| `QUERYDECK_KEY_PATH` | `~/.querydeck/key.json` | App-managed key file location |
| `QUERYDECK_WEB_DIST` | `apps/backend/public` | Folder of the built UI served by the backend |
| `QUERYDECK_AGENT_TOKEN` | — | Agent token read by the stdio MCP shim; `QUERYDECK_TOKEN` is accepted as a fallback |

## Policy validation ranges

Some policy fields have narrower ranges enforced when saving: `limits.maxRows`/`maxDocs` 1–100000, `maxBytes` 1–100000000, `timeoutMs` 1–600000, `maxPageSize` 1–10000, `controls.rate.concurrent` 1–32, `controls.results.maxJsonDepth` 1–256, `elevated.ttlSeconds` 30–86400.
