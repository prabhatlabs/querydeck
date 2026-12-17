Open **Views** and pick a view from the sidebar.

## Run a view

The view page shows a **Run** form built from the view's parameters:

- `string` — text input
- `number` — numeric input
- `boolean` — **Not set** / `true` / `false` select
- Required parameters are marked with `*`; their descriptions appear under the label.

Press **Run**. The result appears in the right column as the JSON response with a summary line (row or document count, duration and a `truncated` flag when a limit cut the result). Errors are shown in place — a missing required parameter, an invalid number, or a policy denial from the server.

## Inspect and edit

- The **Definition** panel shows the stored JSON template.
- **Edit** opens the edit route (`/views/:viewId/edit`), where the name, description, definition and parameters can be changed. The workspace and sharing are not editable there; the right column keeps showing the last result while you edit.
- **Agent access** opens the sharing dialog: tick the agents allowed to run this view and press **Save access**. Only listed agents see the view, and the agent must also be bound to the view's workspace.
- **Delete** removes the view after a confirmation; agents shared on it can no longer run it.

## What agents see

An agent's `list_saved_views` returns views shared with that agent or created by it, in workspaces it is bound to. `run_saved_view` accepts the view `id` (or its exact name) and `params` as data; the run is re-checked against the agent's policy (operations, limits, object rules, field masking) and logged like any other operation.

When an agent's workspace policy enables `controls.views.manage`, the agent can also create, update and delete its own views via `create_saved_view`, `update_saved_view` and `delete_saved_view`. Agent-created views are owned by the creating agent (shown as "created by ..." on the view), validated against its current policy at create/update time, and cannot change sharing — humans still control sharing and can edit or delete them.
