Every agent has one policy per bound workspace. Open **Agents → (agent) → Policy**, pick the workspace, and edit it in the form or in JSON. **Save policy** sends the change to the server, which validates it against the policy schema before storing it.

## What a policy controls

- **Operations** — the allow/deny matrix evaluated for every call. Everything not enabled is denied.
  - SQL: `read`, `insert`, `update`, `delete`, `ddl`.
  - MongoDB: `find`, `aggregate`, `count`, `estimatedCount`, `distinct`, `describe`, `insert`, `update`, `delete`.
- **Limits** — `maxRows` (SQL) / `maxDocs` (MongoDB), `maxBytes` and `timeoutMs`, plus `maxPageSize` (clamps Mongo find/aggregate page/document limits and SQL resume page sizes). A policy can only lower the server ceilings; it can never raise them.
- **Environment** — `dev`, `staging` or `prod`; presets set it and audit alerts react to it.
- **Controls** — the detailed rule groups: dangerous operations (`export`, `fullScan`, `crossCollection`), objects (allow/deny lists, `systemDeny`, `viewOnly` — enforced as a hard agent boundary allowing only views), fields (secret patterns, masking mode `off|redact|hash|partial`, per-object allow/deny, per-operation rules, applied by source column/lineage so SQL aliases/subqueries/CTEs/joins and Mongo aggregation projections cannot bypass masking), rows (`mandatoryFilters`, `defaultFilters`, `maxAgeDays` recency window that fails closed when no date column/field can be resolved unless elevated, `piiClasses`), results (pagination `requirePagination`/`autoInjectLimit`, truncation `marker|resume|deny`, cost and size budgets), rate (`perMinute`, per-operation, `concurrent`), audit (`queryText` retention; alerts including `largeScan`) and views (`manage` lets the agent create/edit/delete its own saved views conforming to this policy — default off). These are edited in the JSON view — see **Policy JSON reference** for every key.
- **Engine rules** — SQL: statement rules (`multi`, joins, subqueries, CTE depth, recursive CTE, `FOR UPDATE`, `SELECT INTO`, `EXPLAIN ANALYZE`), `ddlAllow`, performance guards, write caps (`structuredOnly` must remain `true` — raw SQL writes are always blocked, `maxAffectedRows`, `returning`, `upsert`, `softDeleteField`, `truncate`). MongoDB: find rules (empty filters, depth, operators, sort allowlist, index requirements, read preference), aggregate rules (allow/denylist stages, `maxStages`, terminal limit, `$lookup` / `$facet`), count/describe rules, write caps (`maxMatched`, `maxModified`, update operators, `replacement`, `upsert`, `multi`, soft delete, required fields), admin switches (`indexes`, `dropDatabase`, `renameCollection`, `transactions`, `changeStreams`, `gridfs`, `users` — all off by default).
- **Elevated envelope** — `elevated.enabled`, `elevated.ops`, `elevated.scopes` and `elevated.ttlSeconds`. See **Elevated access**.

## Presets

The preset dropdown is a shortcut that applies a known-safe policy shape. The server seeds new agents with the same definitions the UI applies.

| Preset | What it sets |
| --- | --- |
| **Read analytics** (default) | Read-only operations, bounded limits |
| **Support lookup** | Read-only, `maxAgeDays = 90`, field masking mode `partial` |
| **Ops write** | Read + insert + update (no delete/DDL); SQL `maxAffectedRows = 25`; Mongo disables `aggregate` and caps matched/modified at 25 |
| **Prod read** | Read-only, environment `prod`, `maxRows`/`maxDocs` 500, `maxPageSize` 100, `timeoutMs` 15000, rate 60/min, export off |

Choosing a preset rewrites the relevant fields on the draft. Further edits switch the preset to `custom`.

## Form vs JSON

- **Form** — operation checkboxes, the rows/docs, bytes and timeout limits, and the elevated-access editor.
- **JSON** — the full policy document. Toggle with the **JSON** button; invalid JSON or schema violations are reported before saving. Object, field, row, result, rate and audit controls and the engine sections live here.

## Policy simulator

**Simulate** (next to the preset dropdown) runs the same decision code as the live pipeline without executing anything. Paste a SQL statement, a Mongo filter or an aggregation pipeline (with database/collection for Mongo) and see the allow/deny decision, the rule that decided it and the effective limits.

## Version history

**History** lists saved versions of the workspace policy: version id, timestamp, author and the full JSON. Each save creates a new version, so you can compare or roll back by copying an earlier policy back into the editor.

## Defaults when unset

An agent with no stored policy for a workspace falls back to the read-only default: operations read-only, limits `maxRows`/`maxDocs` 1000, `maxBytes` 5,000,000, `timeoutMs` 30000, `maxPageSize` 500, secret-like fields masked (`redact`), system catalogs denied, rate 120/min, 2 concurrent operations. The **Effective access** panel on the agent page shows the resulting values.
