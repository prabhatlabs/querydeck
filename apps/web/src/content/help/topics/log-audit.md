The **Query Log** (`/log`) is the audit trail for every action routed through QueryDeck — human or agent, allowed, blocked or failed.

## Columns

| Column | Meaning |
| --- | --- |
| **Time** | When the operation ran |
| **Status** | `success`, `failure` or `blocked` |
| **Actor** | `human:local` or `agent:<agent id>` |
| **Policy** | `allowed`, `blocked` or `n/a` |
| **Operation** | What was attempted (e.g. a SQL operation, a tool call, a workspace action) |
| **Duration** | Server-side duration in milliseconds when measured |
| **Summary** | Short result summary (rows/docs, target, deny reason when blocked) |

## Filters and refresh

Narrow the list by **status**, **policy decision**, **actor** (the local human or a named agent) and **workspace**, and choose how many rows to return (default 100, server maximum 500). **Auto-refresh every 10 seconds** is on by default; toggle it off or press the **Refresh** button to reload manually.

## What is recorded

- One append-only row per operation, written through the shared query-log wrapper — both the human API and the MCP tools go through it.
- Blocked attempts are recorded with the deny reason and the rule that decided.
- Row fields also include a **filter hash**, cost estimate, query id (for truncated results that can be resumed), query-text mode, and a **hash chain**: each row stores the previous row's hash and its own, so tampering with history is detectable.
- Operations performed under an elevation grant carry a `break_glass` flag on the audit row and raise a `break_glass` policy alert. The log table has no dedicated break-glass column.
- Policy alerts are also raised for production writes (`prodWrite`) and denied-call spikes (`denySpike`) when the policy enables them.

## Retention

The log is pruned at startup and once a day with fixed defaults: entries older than 30 days are dropped, and only the newest 10,000 rows are kept. There are no environment variables for these values. The same prune clears expired stored result pages and acknowledged policy alerts older than 30 days.

Query text retention for agent operations follows the policy's `audit.queryText` setting: `full`, `hash` or `redact`. Human operations keep their full operation text.
