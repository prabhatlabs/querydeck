The schema canvas draws the tables (PostgreSQL) or collections (MongoDB) of a workspace and the foreign-key relationships between them.

## Open it

Workspace shell → **Schema** (`/workspaces/:id/schema`). Use the selector in the top-right of the canvas, left of **Reset layout**, to switch scope: PostgreSQL lists the schemas of the connected database (one connection URI targets one database), and MongoDB lists the databases available on the connection. The selected scope is kept in the URL (`/workspaces/:id/schema/:scope`), so reloads and links open the same view. Without a selected scope, PostgreSQL defaults to the `public` schema (or the first schema when `public` is absent) and MongoDB opens the first database. The explorer's current table or collection selection is not passed to the canvas.

## What you see

- One node per table or collection, listing its columns/fields with their types (primary keys are bolded on PostgreSQL).
- Edges for foreign keys on PostgreSQL. The MongoDB canvas has no edges — inferred Mongo references are not drawn.
- Zoom, pan, minimap and fit-to-view controls.

Use the **Tables** / **Collections** menu in the top-right toolbar to select or deselect which nodes are shown. All tables/collections are selected by default; **Select all** restores every node. An empty visible selection falls back to showing all tables/collections.

## Layout memory

Node positions, hidden tables/collections and the viewport (pan and zoom) are saved per workspace, engine and scope. Drag nodes, change the selection or pan/zoom to arrange the canvas; changes are persisted server-side (throttled to at most one save every 2 seconds) and the same layout is restored next time.

**Reset layout** discards the saved positions, hidden-node selection and viewport for the selected scope, shows every table/collection and re-fits the graph.
