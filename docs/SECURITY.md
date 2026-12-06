# Security model

## Guarantees

- **Single-user login required.** The app is local-first for one user. First run seeds a default password `admin@123` (shown on the login page until changed); the UI forces a password change after first login, then the hint is gone. Passwords are hashed (scrypt) in SQLite; sessions are HttpOnly cookies with server-side hash storage.
- **Localhost-only.** Default bind `127.0.0.1`; no LAN exposure unless explicitly configured.
- **Host/Origin validated** on every request (CSRF / DNS-rebinding defence).
- **Read-only by default.** An agent starts with no workspace access; binding a workspace grants read/find only. Writes (insert/update/delete/ddl) are denied until explicitly enabled in the per-workspace policy.
- **Fail closed.** Missing token, unbound workspace, policy denial, and malformed args all return 4xx and log a blocked entry.
- **Tokens are hashed at rest** (SHA-256) and shown once. Revocation is immediate.
- **Credentials encrypted at rest** (AES-256-GCM, scrypt-derived key); the key lives outside SQLite — `QUERYDECK_PASSPHRASE` env override, else an app-managed key file at `~/.querydeck/key.json` (0600, auto-generated on first use, changeable in Settings). URIs are redacted from every log/error.
- **Limits enforced server-side:** max rows/docs, max result bytes, query timeout, per-agent rate limit (120/min).
- **Database-native backstop.** Agents should connect via restricted roles (see below) — a policy bug cannot write when the role cannot write.

## Policy precedence

Evaluation is **default-deny**; the most specific scope wins:

1. Table / collection scope (table-level or collection-level overrides)
2. Schema / database scope
3. Workspace scope (the agent's per-workspace policy)

Within a scope, the operation flag decides. Unknown operations are denied. Rules match by table/collection NAME even when the query omits the schema/database: if an unqualified name could match a denying rule, the operation is denied (fail closed). Implemented in `packages/core/src/agents/policy.ts` (`evalSqlOperation` / `evalMongoOperation`).

MCP tool sets are engine-scoped: a Postgres-only agent sees only SQL tools, a MongoDB-only agent only Mongo tools. Tool visibility is not authorization — every call is re-checked by the services. Table/collection/schema/database listings omit scopes the policy denies.

MCP tools take a `workspace` argument whose canonical value is the ID from `list_workspaces`. A display name is accepted only when unambiguous among that agent's **bound** workspaces; unbound workspaces are never consulted or named in errors. If exactly one bound workspace of the tool's engine exists, the argument may be omitted. Resolution (`packages/core/src/agents/workspace-ref.ts`) is ergonomics only — the resolved ID still goes through `guard*`.

## Agent-visible output

Every MCP tool result passes through `sanitizeAgentResult` (`packages/core/src/agents/redaction.ts`) at the transport boundary. Credential-like keys (passwords, recoverable passwords, tokens, API keys, secrets, Google subject IDs, payment identifiers) are replaced with `[REDACTED]`, recursively. This is defence in depth, not authorization, and it does not change the full-fidelity results returned to the human UI/REST path. Redaction is key-based: a pipeline that aliases a secret to an innocuous field name is not caught — use restricted DB roles and explicit projections for those cases.

## Restricted DB roles (defense in depth)

**PostgreSQL** — run once with your _admin_ credentials (generators in `packages/sql/src/roles/service.ts`):

```sql
-- Read-only agent role (example):
CREATE ROLE querydeck_agent_ro LOGIN PASSWORD 'CHANGE_ME';
GRANT CONNECT ON DATABASE querydeck TO querydeck_agent_ro;
GRANT USAGE ON SCHEMA public TO querydeck_agent_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO querydeck_agent_ro;
```

Then point the workspace URI at the restricted user, so even a policy bug can't write.

**MongoDB** (`packages/mongo/src/roles/service.ts`):

```js
db.getSiblingDB("app").createUser({
  user: "querydeck_agent_ro",
  pwd: "CHANGE_ME",
  roles: [{ role: "read", db: "app" }],
});
```

## Limits of the model (read these)

- The unified log records **only QueryDeck-routed activity**. If an agent can read the real connection string elsewhere (`.env`, env vars, shell history), it can bypass QueryDeck entirely. Keep credentials out of the agent's reach.
- SQL parsing is a real parser (`pgsql-ast-parser`), not keyword checks — but it is not a replacement for the read-only role.
- `EXPLAIN ANALYZE` executes the query; the UI warns. Blocked aggregation stages (`$out`, `$merge`, `$where`, `$function`) are denied before execution.
- Rate limiting is in-memory per process; persistent limits are Phase 5 follow-up.
