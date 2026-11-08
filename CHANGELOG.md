# Changelog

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
