# Changelog

## 2.0.0 — in development

Policy v2 (clean break; dev databases should be reset):

- **Policy schema** — shared `controls` (objects/fields/rows/results/rate/audit/dangerous), SQL statement/DDL/performance/write controls, Mongo find/aggregate/count/describe/write/admin controls, and elevated-access settings. Zod-strict, safe defaults, hard ceilings.
- **Enforcement** — SQL join/subquery/CTE/locking/`SELECT *` gates, DDL allowlist, session settings, cost/seq-scan gate, capped/soft-delete writes, `RETURNING` modes, auto-LIMIT, row-filter injection.
- **Mongo** — stage allowlist/denylist, gated `$lookup`/`$facet` with caps, empty-filter policy, operator/sort allowlists, index/hint guards, BSON caps, write caps, required fields, collection patterns, capped-collection protection.
- **Agent output** — policy-driven field masking and truncation/resume (`query_id` spool).
- **Governance** — approvals, TTL elevation grants, write confirmations, prod-binding approval, saved views, policy simulator, version history, audit hash chain + alerts.
- **Workspaces** — environment (`dev|staging|prod`) and optional read-replica URI with per-binding target.
- **UI** — Approvals and Views pages, preset selector, simulator dialog, policy history; workspace environment/replica fields.

## 1.0.0 — 2026-11-08

Full release (Phases 0–5):

- **Phase 0 (spikes):** Hono + `node:sqlite` + Postgres/Mongo connectivity, MCP Inspector round-trip, stdio detached auto-start, `pgsql-ast-parser` evaluation (11/11), Mongo driver check, passphrase-derived credential encryption.
- **Phase 1 (core + SQL):** workspace manager (encrypted URIs), PostgreSQL explorer, paginated data viewer with sort/filter + CSV/JSON export, Monaco SQL editor with EXPLAIN, unified log with attribution.
- **Phase 2 (Mongo):** explorer (databases/collections/stats), document viewer (JSON + inferred table), structured-JSON find/aggregate/count + writes, blocked-stage validation, logging.
- **Phase 3 (MCP read-only):** agent profiles + hashed tokens, workspace binding, 17 namespaced MCP tools (SQL + Mongo) over Streamable HTTP and stdio shim, per-agent rate limits, `get_permissions`.
- **Phase 4 (policy + writes):** per-workspace policy schemas with most-specific-scope precedence, policy UI + effective-permissions preview, structured SQL insert/update/delete, structured Mongo writes, raw-SQL-write refusal, blocked-attempt logging, restricted-role generators.
- **Phase 5 (hardening):** Host/Origin + body caps, redaction, file permissions, CI matrix (Linux/Windows/macOS), setup/security/release docs.

## 0.1.0 — 2026-11-08

Phase 1 preview.
