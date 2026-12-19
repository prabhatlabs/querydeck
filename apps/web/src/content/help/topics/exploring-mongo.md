Open a MongoDB workspace and pick a collection in the explorer.

## Explorer

- Databases → collections tree; the search box filters by name; the refresh button reloads databases, collections and the open collection.
- Selecting a collection opens `/workspaces/:id/docs/:db/:collection`.
- MongoDB views are listed as collections and read like any other collection.
- Right-click a database for **New collection…** and **Drop database…** (confirmation required).
- Right-click a collection for **Insert document…**, **Rename collection…** and **Delete collection…**.

## Documents tab

- **Filters** — a structured filter builder plus an **Advanced (JSON)** panel with raw Filter and Sort editors. Builder values are parsed as JSON when possible (numbers, booleans, objects); otherwise they are used as strings. Nested fields use dot notation. Press **Apply** to run pending JSON filter/sort changes.
- **Sort** — the Sort menu sets a single field to ascending or descending (`{ "field": 1 | -1 }`); use the Advanced (JSON) Sort editor for multi-field or arbitrary sorts.
- **Fields** — the Fields menu hides or shows columns in the current view (`_id` stays visible).
- **View mode** — the header toggle switches between JSON cards and a table view.
- **Distinct** — the header's Distinct dialog lists the distinct values of one field (with an optional JSON filter). The current filter is prefilled when it is valid JSON.
- **Write menu** — **Insert document**, **Update documents** and **Delete documents** open a JSON editor dialog. Writes are policy-checked server-side; `$out`, `$merge`, `$where`, `$function`, `$accumulator`, `$currentOp`, session/stats and change-stream stages are always rejected, `$lookup` / `$graphLookup` / `$unionWith` require `mongo.aggregate.lookup.enabled`, and `$facet` requires `mongo.aggregate.facet.enabled`. Update and delete with an empty filter are refused (`BROAD_FILTER`).
- **Export** — download the collection as CSV or JSON from the header menu.

## Structure tab

Summary tiles for namespace, document count, size on disk and average document size; inferred fields from the sampled documents (types, presence count and a mixed-type marker); and the collection's indexes. **Create index** opens a dialog with field/direction rows and a unique option; non-`_id_` indexes can be dropped after confirmation. For agents these are gated by `mongo.admin.indexes`.

## Role script

The workspace menu's **Role script** dialog generates the equivalent least-privilege MongoDB role script for `read` or `write` mode. QueryDeck never runs it.
