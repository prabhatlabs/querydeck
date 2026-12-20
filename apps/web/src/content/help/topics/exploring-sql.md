Open a PostgreSQL workspace and pick a table (or view) in the explorer. Database views are listed with an eye icon and read like tables.

## Explorer

- Schemas → tables tree for the workspace; the search box filters by name.
- Selecting a table opens `/workspaces/:id/table/:schema/:table`.
- Tables are shown schema-qualified as `schema.table`; views and materialized views use the eye icon and read like tables.
- The explorer toolbar has a **Schema** button to create an empty schema and a refresh button that reloads schemas, tables and the open table.
- Right-click a schema for **New table…**, **New view…** and **Delete schema…** (empty schemas only).
- Right-click a table for **Add column…**, **Edit column…**, **Rename table…**, **Truncate table…** and **Delete table…**.

## Data tab

- **Filters** — add one or more column filters using the operators `contains`, `equals`, `not equals`, `starts with`, `ends with`, `is null` and `is not null`.
- **Sort** — use the **Sort** menu or click a column header's sort button to cycle ascending, descending and unsorted.
- **Columns** — the **Columns** menu hides or shows columns and lets you drag them to reorder (or move a focused column with the up/down arrow keys).
- **View mode** — switch between grid (table) and list (row cards) views.
- **Pagination** — page through rows, change the page size (server cap is 500) and refresh the current page.
- **Write menu** — **Insert row**, **Update rows** and **Delete rows** open a dialog where you fill in the columns and values. Cells and the row detail panel can also be edited and saved inline. Writes are server-confirmed and logged.
- **Column** — the **Column** header button opens **Add column** (column name, data type, nullable, default value); clicking a column name in the grid opens the edit-column dialog (rename, type, nullability, default) and runs DDL on the table.
- **Export** — download the table as CSV or JSON.
- **Import** — the **Import** button (and the table's context menu) bulk-loads CSV or a JSON array through the server-side policy pipeline. Pick the format, choose what happens on conflicts (`error` rolls back, `skip` ignores existing keys, `upsert` updates them), and map columns when the file has no header. Every import is audited and capped at 25 MB per request.

## Structure tab

Columns with types, nullability and defaults, primary-key and foreign-key constraints, and indexes. The **Foreign keys** section pairs each column with its referenced `schema.table.column` (composite keys included); clicking a target opens that table.

Structure actions: **Drop** on a column or constraint removes it after confirmation; **Add foreign key** creates a single-column foreign key; **Add constraint** creates a primary-key, unique or check constraint; **Create index** opens a dialog with column checkboxes and a unique option; **Drop** on a non-primary index removes it. Every DDL action is confirmed, policy-checked server-side and logged.

Sequences, functions, enums, triggers and extensions under a schema are listed in the explorer tree. Click one to open its catalog-generated definition (for example `pg_get_functiondef` for functions) in a read-only panel with copy support.

## Role script

The workspace menu's **Role script** dialog generates a least-privilege SQL script for a database role. Choose `read` or `write` mode, the role name (default `querydeck_agent_ro`) and the schema (default `public`). QueryDeck never runs it — a database admin executes it with their own credentials. This is the optional defense-in-depth layer described in **Security & keys**.
