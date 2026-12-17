The schema canvas draws the tables (PostgreSQL) or collections (MongoDB) of a workspace and the foreign-key relationships between them.

## Open it

Workspace shell → **Schema** (`/workspaces/:id/schema`). The canvas picks the scope itself: PostgreSQL defaults to the `public` schema (or the first schema when `public` is absent); MongoDB opens the first database. The explorer's current selection is not passed to the canvas.

## What you see

- One node per table or collection, listing its columns/fields with their types (primary keys are bolded on PostgreSQL).
- Edges for foreign keys on PostgreSQL. The MongoDB canvas has no edges — inferred Mongo references are not drawn.
- Zoom, pan, minimap and fit-to-view controls.

## Layout memory

Node positions and the viewport (pan and zoom) are saved per workspace, engine and scope. Drag nodes or pan/zoom to arrange the canvas; changes are persisted server-side (throttled to at most one save every 2 seconds) and the same layout is restored next time.

**Reset layout** discards the saved positions and viewport and re-fits the graph.
