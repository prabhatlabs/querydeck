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
- Operations performed under an elevation grant carry a `break_glass` flag/column on the audit row and raise a `break_glass` policy alert.
- Policy alerts are also raised for production writes (`prodWrite`), full/large scans (`largeScan`), and denied-call spikes (`denySpike`) when the policy enables them.
- Every authenticated MCP tool call is audited once — including pre-engine workspace/argument validation errors, saved-view resolution errors and `sql_resume` — while unknown tools/methods remain protocol errors.

## Retention

Choose **Log retention** in **Settings** to automatically delete entries older than **7 days**, **14 days** (default), **30 days**, or **Never**. The backend applies the setting once at startup and then every 30 minutes while it is running. Age-based modes also keep only the newest 10,000 rows. **Never** disables age-based deletion, but a 20,000-row cap still applies so the log stays bounded. The same sweep clears expired stored result pages and acknowledged policy alerts older than 30 days.

## Deleting logs

The **Delete all logs** button in the Query Log page header opens a confirmation dialog that permanently removes every log entry. Deleting is irreversible, and the purge itself is recorded as a new log entry. There is no edit API, and agents cannot delete log entries.

Query text retention for agent operations follows the policy's `audit.queryText` setting: `full`, `hash` or `redact`. Human operations keep their full operation text.
