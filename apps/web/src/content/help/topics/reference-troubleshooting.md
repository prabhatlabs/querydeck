## The agent cannot see a workspace

It is not bound to it. Open **Agents → (agent) → Workspaces**, tick the workspace and save. `list_workspaces` only returns bound workspaces.

## The agent sees SQL tools but not Mongo tools (or vice versa)

Tool visibility is engine-scoped: `sql_*` tools are registered only when the agent is bound to at least one PostgreSQL workspace, and `mongo_*` tools only when it is bound to at least one MongoDB workspace. Bind the agent to a workspace of the other engine under **Agents → (agent) → Workspaces**.

If the workspace is already bound, the MCP client is showing a stale tool list. Clients fetch the tool list once when they connect, so a binding added later is not pushed into an open session. Reload or reconnect the client (for OpenCode: `/reload`, or `opencode service restart`), then retry. `querydeck_ping` reports the server's current bound workspaces and enabled tool groups, which tells you whether the binding is missing (server agrees) or the client is stale (server lists the group but the client has no tools).

## An agent call is refused with "blocked"

The policy denied the operation. Open **Agents → (agent) → Policy** for that workspace and check the operation, limits and object rules — or use **Simulate** to test the exact statement. If the operation is meant to be requestable, enable the **Elevated access** envelope. The Query Log entry shows the deny reason and the rule.

## The tool cannot resolve the workspace

The agent passed a display name that does not match exactly one bound workspace of that engine, or an id it is not bound to. Call `list_workspaces` and pass its `id` field; a display name works only when it matches exactly one bound workspace of that engine. Omit `workspace` when the agent has exactly one bound workspace of that engine.

## View creation or running fails

- `VIEW_INVALID` — reported when creating, updating or running a view whose definition is invalid or incomplete: empty `sql` for PostgreSQL; missing `db`/`collection` or a non-empty `pipeline` for MongoDB; SQL with writes, multiple statements, locking clauses or raw positional `$n` placeholders; or a definition in the other engine's shape.
- `VIEW_ENGINE_MISMATCH` — the view belongs to a workspace of the other engine.
- `VIEW_PARAM_UNKNOWN` — a supplied parameter or a `:name` / `":name"` placeholder is not declared in the view's `params`.
- `VIEW_PARAM_MISSING` / `VIEW_PARAM_UNKNOWN` / `VIEW_PARAM_INVALID` — check the parameter names and types declared in the Parameters JSON. A placeholder must be exactly `":name"`, and a `number` parameter must be numeric.
- Definition and parameter JSON are validated strictly; unknown fields are rejected with a validation message naming the field.

## Agent calls return 401

The token was revoked or the profile was deleted. **Reactivate** a revoked agent to make the same token work again, or create a new agent and copy the new token.

## A query hits the row or size limit

Truncated SQL results carry a `query_id` resume handle, and the SQL editor shows a banner with **Load more** to page the remaining rows from the stored result without re-running the query (agents can use `sql_resume` or `POST /api/sql/resume`). Stored pages expire after 15 minutes. Policy limits (`maxRows`/`maxDocs`, `maxBytes`) can be raised up to the server ceilings; the server caps themselves cannot.

## "Too many requests" / rate limited

The actor exceeded the per-minute rate or the agent exceeded its concurrency limit. Raise `controls.rate.perMinute` in the agent policy (up to the ceiling) or slow the client down. Login is separately limited to 10 attempts per minute.

## "Test connection" fails

**Test connection** shows a toast using the stored URI — there is no custom-URI dialog and no latency figure. Check the URI scheme (`postgres://`, `postgresql://`, `mongodb://`, `mongodb+srv://`), the SSL mode (cloud hosts usually need **Require**), and that the database is reachable from this machine. The toast shows the driver error on failure.

## I forgot the password

The single local user's password hash is stored in the app database at `~/.querydeck/querydeck.db` (or `QUERYDECK_DB_PATH`). There is no reset command: while signed in, change it from **Settings → Password**. Deleting the app state database resets the password to the default but also wipes workspaces, agents, saved views and logs. Changing the default password also removes the `admin@123` hint from the login page.

## The connection URI is masked

In edit mode the saved connection string is loaded in full (including the password) so it can be edited directly. Leaving the URI untouched keeps the stored connection. If only a redacted URI with `***` is shown, enter the full connection string including the password to replace it.

## Help search finds nothing

Search is a case-insensitive **substring** match (not whole-word). All whitespace-separated terms must match somewhere in a topic's title, keywords, headings, description or body (AND), and only the top 20 matches are shown. Use fewer, shorter terms.
