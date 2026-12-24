# Security model (v2)

## Guarantees

- **Single-user login required.** The app is local-first for one user. First run seeds a default password `admin@123` (shown on the login page until changed); the UI forces a password change after first login, then the hint is gone. Passwords are hashed (scrypt) in SQLite; sessions are HttpOnly cookies with server-side hash storage.
- **Localhost-only.** Default bind `127.0.0.1`; no LAN exposure unless explicitly configured.
- **Host/Origin validated** on every request (CSRF / DNS-rebinding defence).
- **Read-only by default.** An agent starts with no workspace access; binding a workspace grants read/find only. Writes (insert/update/delete/ddl) are denied until explicitly enabled in the per-workspace policy.
- **Fail closed.** Missing token, unbound workspace, policy denial, malformed args, unparseable SQL and blocked Mongo stages all return 4xx and log a blocked entry.
- **Hard ceilings.** Policy limits are combined with global caps using `min()` (`packages/core/src/limits/service.ts`): rows/docs, bytes, timeout, page size, rate, concurrency and cost. A policy can only lower a ceiling.
- **Agent tokens** are looked up by SHA-256 hash at rest and stored alongside an AES-256-GCM encrypted copy (same local key as workspace credentials) so the signed-in local human can reveal or copy a token from the agent page. The reveal endpoint is human-session-only and never logged. Rotation issues a new token and invalidates the previous one immediately; revocation is immediate.
- **Credentials encrypted at rest** (AES-256-GCM, scrypt-derived key); the key lives outside SQLite — `QUERYDECK_PASSPHRASE` env override, else an app-managed key file at `~/.querydeck/key.json` (0600, auto-generated on first use, changeable in Settings). Primary and read-replica URIs are both encrypted and redacted from every log/error.
- **Database-native backstop.** Agents should connect via restricted roles (see below) — a policy bug cannot write when the role cannot write.

## Policy v2

Policies are per-agent, per-workspace JSON validated by Zod (`SqlPolicySchema` / `MongoPolicySchema`). Unknown keys are rejected; invalid stored rows fall back to the read-only default (never open).

Sections:

- **Operations** — SQL `read/insert/update/delete/ddl`; Mongo `find/aggregate/count/estimatedCount/distinct/describe/insert/update/delete`.
- **Scopes** — workspace/schema/table (SQL) or workspace/db/collection (Mongo). Most-specific wins.
- **`controls` (shared)**:
  - `objects` — database/schema/table allow+deny, system catalog/collection protection, view-only listing.
  - `fields` — secret patterns, masking mode (`redact|hash|partial`), per-object allow/deny, per-operation profile, forbid `SELECT *` / empty Mongo projection.
  - `rows` — mandatory/default predicates, max age, PII field classes.
  - `results` — pagination requirement, auto-`LIMIT`, truncation mode (`marker|resume|deny`), cost budget, JSON depth/BSON byte caps.
  - `rate` — per-minute (global + per-op) and per-agent concurrency.
  - `audit` — query-text retention (`full|hash|redact`) and alert thresholds.
  - `dangerous` — export / full-scan / cross-collection tiers (SQL unbounded reads and cross-schema joins, Mongo empty-filter/unbounded reads and cross-collection stages; elevation scopes are checked at mint and use time).
- **`sql`** — statement limits (multi-statement, joins/join types, subqueries, CTE depth, locking clauses, `EXPLAIN ANALYZE`), DDL allowlist, session performance settings (`statement_timeout`, `idle_in_transaction_session_timeout`, `work_mem`, parallel workers, `search_path`), and structured-write controls (`maxAffectedRows`, `RETURNING` mode, upsert, soft-delete, truncate).
- **`mongo`** — find controls (empty filter, depth/keys, operator/sort allowlists, index/hint requirements, `allowDiskUse`, read preference), aggregate stage allowlist/denylist with gated `$lookup`/`$facet` and caps, count/distinct/describe toggles, write caps (`maxMatched`/`maxModified`), update-op allowlist, upsert/multi, soft-delete, collection patterns and required fields, admin toggles.
- **`elevated`** — the self-service elevation envelope: whether it is allowed, which operations may be elevated, which objects it covers, and the maximum lifetime of a grant.

### Precedence

Evaluation is **default-deny**; the most specific scope wins:

1. Table / collection scope
2. Schema / database scope
3. Workspace scope (the agent's per-workspace policy)

Within a scope, the operation flag decides. Unknown operations are denied. Rules match by table/collection NAME even when the query omits the schema/database: if an unqualified name could match a denying rule, the operation is denied (fail closed). Implemented in `packages/core/src/agents/policy.ts` (`evalSqlOperation` / `evalMongoOperation`, `sqlObjectAllowed` / `mongoObjectAllowed`).

MCP tool sets are engine-scoped: a Postgres-only agent sees only SQL tools, a MongoDB-only agent only Mongo tools. Tool visibility is not authorization — every call is re-checked by the services. Table/collection/schema/database listings omit scopes the policy denies.

MCP tools take a `workspace` argument whose canonical value is the ID from `list_workspaces`. A display name is accepted only when unambiguous among that agent's **bound** workspaces; unbound workspaces are never consulted or named in errors. Resolution (`packages/core/src/agents/workspace-ref.ts`) is ergonomics only — the resolved ID still goes through `guard*`.

### Read replicas

A workspace may store a read-replica URI. An agent binding can target `primary|replica`; read paths resolve the replica URI, while writes always use the primary. If a replica target is selected but no replica URI is configured, reads fail with `REPLICA_NOT_CONFIGURED` rather than silently falling back.

## Elevated access

The policy is the only gate. There is no approval queue and no human decision in the request path.

An agent that needs an operation its base policy denies may **request elevation** (`request_elevation`). The request is
checked against the policy's `elevated` envelope — `enabled`, the allowed `ops`, the covered `scopes`, and a TTL capped
by `elevated.ttlSeconds`. If it fits, a scoped `elevation_grants` row is minted immediately and expires on its own;
if it does not, the request is refused with `ELEVATION_NOT_ALLOWED`. No one has to approve anything.

- The envelope is enforced **at mint time and again at use time**, so tightening the policy revokes live grants.
- Object allow/deny rules (`objects`) always apply — elevation relaxes the operation matrix only, never the object rules.
- Active grants are consulted only after the base policy denies an operation.
- Elevated use is logged as break-glass (`break_glass=1`) and raises a `break_glass` alert.
- Grants can be revoked from the Elevated access page. The policy simulator reflects active grants and flags operations
  that the envelope would permit, so a simulated query matches runtime behaviour.

Bindings are effective immediately: a prod workspace grants read-only access under the `prod-read` policy (tighter
limits, slower rate, export disabled, `environment=prod` so prod writes are alerted). Writes in prod require the
human to enable them in the policy.

## Agent-visible output

Every MCP tool result passes through `sanitizeAgentResult` (`packages/core/src/agents/redaction.ts`) at the transport boundary. Credential-like keys (passwords, recoverable passwords, tokens, API keys, secrets, Google subject IDs, payment identifiers) are replaced with `[REDACTED]`, recursively.

On top of that, policy-driven field masking (`packages/core/src/policy/fields.ts`) runs inside the engine services for agents only: secret patterns, per-object allow/deny lists, per-operation profiles and PII classes, with `redact|hash|partial` modes. The human UI/REST path keeps full fidelity.

Masking is applied by source lineage: SQL aliases, expressions, subqueries, CTEs, joins, wildcards and UNIONs and Mongo aggregation projection/group aliases are traced back to source fields so alias spoofing cannot bypass field/PII/allow-list masking. Ambiguous/opaque shapes fail closed; restricted DB roles remain recommended defense in depth.

## Saved approved views

A saved view is a parameterized, pre-approved query template. PostgreSQL definitions hold one read-only SQL statement; MongoDB definitions hold an aggregation pipeline. Parameters are bound as data, never interpolated/code. Agents see views explicitly shared with them or created by them (while bound to the workspace); every run still passes through the normal policy pipeline (`packages/{sql,mongo}/src/views`).

Agents may create, update and delete their own views only when the workspace policy enables `controls.views.manage` (off by default). Every create/update is validated against the agent's current base policy with the same engine parser/validators used at runtime — tables/collections, fields, statement and pipeline controls must all be permitted; time-boxed elevation grants never justify persistent view metadata. Agents can never change sharing (`sharedAgentIds`); sharing remains human-controlled, and policy tightening at runtime still blocks existing views.

## Policy simulator

`POST /api/policies/simulate` and the Agent page dialog run the **same** classification and policy-decision code as the live pipeline, with no database connection and no data returned. It reports the matched rule, per-scope decisions, warnings and active-grant coverage.

## Audit

- One append-only `query_log` entry per operation (success, failure or blocked) via `withQueryLog`; MCP pre-engine/validation failures are logged once as `mcp:<tool>` rows, and `get_permissions` returns effective limits + a concise policy summary (no duplicated raw stored policy).
- Fields: actor, workspace, target, operation, policy decision, status, duration, row count, deny reason/rule, filter hash, query text retention mode, `query_id`, cost estimate, break-glass flag.
- Query text is retained per policy (`full`, `hash` or `redact`).
- A SHA-256 hash chain (`prev_hash`/`row_hash`) makes tampering detectable (`verifyLogChain`). There is no edit API. Entries are deleted only by scheduled retention (configurable 7/14/30 days, or Never with a 20,000-row cap) and the human-session-only `POST /api/log/purge` endpoint used by the Query Log page; agents and MCP have no delete path, and each manual purge is itself recorded as a new log row.
- Alerts (`policy_alerts`) fire on break-glass, prod writes (when enabled), large/full scans (`largeScan`) and deny spikes. `break_glass` is persisted as a column on the audit row.
- Agents cannot modify or delete log entries or change their own profiles.
- The UI states plainly that the log covers only activity routed through QueryDeck.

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
- `EXPLAIN ANALYZE` executes the query; agents are blocked from it. Blocked aggregation stages (`$out`, `$merge`, `$where`, `$function`, `$accumulator`, admin stages) are denied before execution.
- `objects.viewOnly` filters explorer listings/schema graphs and denies direct agent access to base tables/collections (only views/materialized views/views are allowed); pair it with views exposed to a restricted role.
- The cost/seq-scan gate adds an `EXPLAIN` round-trip when enabled; it is off by default. `killLongQueries` is a policy field reserved for an ops-only follow-up; server-side `statement_timeout` is the enforced timeout.
- Rate limiting and concurrency are in-memory per process; persistent limits are a follow-up.
