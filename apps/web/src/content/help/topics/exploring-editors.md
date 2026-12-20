Both editors are open from a workspace's editor tab, with a Monaco editor for the query text.

## SQL editor

- Write any PostgreSQL statement and press **Run** (or Ctrl/Cmd+Enter). With text selected, only the selection runs.
- **Format** reformats the editor text with the PostgreSQL dialect. Schema, table and column names are suggested while typing (including `table.` and `schema.` qualifiers).
- **CSV** and **JSON** buttons next to the result header download the loaded result rows.
- **Tabs** keep several query buffers open; they are remembered per workspace in the browser. **+** opens a tab, **×** closes one.
- **History** lists recent SQL queries from the unified log; click one to load it back into the editor (entries whose text was redacted or hashed cannot be loaded).
- **Run in transaction** executes the selection (or the whole editor) as one atomic transaction on the server: either every statement commits or all of them roll back. The result summary reports the statement and row totals. Transaction control statements (`BEGIN`, `COMMIT`, …) are rejected because the runner owns the transaction.
- **Saved** lists your personal saved queries for this workspace, and **Save query** stores the current editor text under a name. Saved queries are only snippets: loading one refills the editor and running it still goes through the normal policy pipeline. Use **Edit** / **Delete** inside the list to manage them.
- **EXPLAIN** toggles plan mode: when active, Run sends the statement through `EXPLAIN` and shows the plan JSON plus the server warning.
- The web editor has no separate **EXPLAIN ANALYZE** control. If the response carries `analyze_executes: true`, the result shows the warning badge **EXPLAIN ANALYZE executes the query!**. Agents are blocked from EXPLAIN ANALYZE entirely.
- Before running, the statement is classified (best effort, no database access). If it can modify data — or executes through `EXPLAIN ANALYZE` — a confirmation dialog lists the statement types and tables; the server still enforces policy after you confirm. Confirmed writes are flagged with a destructive badge in the result.
- Results show duration, row count, result types and referenced tables, with **Table** and **JSON** views.
- While a statement runs, **Cancel** appears next to Run and asks the server to stop the statement (best effort). The 30-second server timeout remains the hard stop.

## MongoDB editor

- Two modes: **Find** and **Aggregate**. Press **Run** (or Ctrl/Cmd+Enter) to execute and **Explain** to view the `executionStats` plan.
- Loaded result rows can be downloaded as **CSV** or **JSON** from the result header.
- The editor takes a JSON object with `db` and `collection`, plus `filter`, `projection`, `sort`, `skip` and `limit` in Find mode or a `pipeline` array in Aggregate mode. Each run uses exactly the JSON you provide: projection, sort and skip are not inherited from the collection viewer.
- Input is structured JSON only. The editor banner names the common blocked operators — `$out`, `$merge`, `$where`, `$function` — and the server always blocks those plus `$accumulator`, `$currentOp`, session/stats and change-stream stages. Cross-collection stages (`$lookup`, `$graphLookup`, `$unionWith`) require the policy setting `mongo.aggregate.lookup.enabled`; `$facet` requires `mongo.aggregate.facet.enabled`.
- Results show duration, document count and field count, with **Table** and **JSON** views; click a table column header to sort. When a find is cut by the row limit, a truncation banner offers **Next page** (advances `skip`); a capped aggregate shows a banner asking for a tighter `$limit` or filters.
- **Saved** lists your personal saved Mongo queries for this workspace, and **Save query** stores the current editor body (find or aggregate) under a name. Loading one restores the mode and refills the editor; the run still goes through the normal policy pipeline.

## Truncated results and resume

When a result is cut by the row or size limit, the response carries a `query_id` resume handle and the SQL editor shows a truncation banner with the rows loaded so far. Press **Load more** to fetch the next page from the stored result instead of re-running the query; the banner disappears once every stored row is loaded. Stored pages expire after 15 minutes, after which the banner reports that the page expired and the query must be re-run. Agents can use the MCP tool `sql_resume` or `POST /api/sql/resume` with the `query_id` (and optional `offset` / `limit`) for the same purpose.
