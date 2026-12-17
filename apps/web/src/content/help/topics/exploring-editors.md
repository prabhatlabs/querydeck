Both editors are open from a workspace's editor tab, with a Monaco editor for the query text.

## SQL editor

- Write any PostgreSQL statement and press **Run**.
- **EXPLAIN** toggles plan mode: when active, Run sends the statement through `EXPLAIN` and shows the plan JSON plus the server warning.
- The web editor has no separate **EXPLAIN ANALYZE** control. If the response carries `analyze_executes: true`, the result shows the warning badge **EXPLAIN ANALYZE executes the query!**. Agents are blocked from EXPLAIN ANALYZE entirely.
- Destructive statements (writes) are flagged with a destructive badge once the server confirms them.
- Results show duration, row count, result types and referenced tables, with **Table** and **JSON** views.
- Long runs are cancelled by the 30-second server timeout; there is no cancel button.

## MongoDB editor

- Two modes: **Find** and **Aggregate**.
- The editor takes a JSON object with `db` and `collection`, plus `filter` and `limit` in Find mode or a `pipeline` array in Aggregate mode.
- Input is structured JSON only. The editor banner names the common blocked operators — `$out`, `$merge`, `$where`, `$function` — and the server always blocks those plus `$accumulator`, `$currentOp`, session/stats and change-stream stages. Cross-collection stages (`$lookup`, `$graphLookup`, `$unionWith`) require the policy setting `mongo.aggregate.lookup.enabled`; `$facet` requires `mongo.aggregate.facet.enabled`.
- Results show duration, document count and field count, with **Table** and **JSON** views; click a table column header to sort.

## Truncated results and resume

When a result is cut by the row or size limit, the response carries a `query_id` resume handle. The web SQL editor has no resume control: use the MCP tool `sql_resume` or `POST /api/sql/resume` with the `query_id` (and optional `offset` / `limit`) to fetch the next page from the stored result instead of re-running the query. Stored pages expire after 15 minutes.
