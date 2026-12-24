An agent is a named profile with its own token, a set of bound workspaces and a per-workspace policy. It is not a database user — it only ever talks to QueryDeck.

Open **Agents → + New agent**.

## What to put in each field

| Field | What to put in |
| --- | --- |
| **Name** | A unique label, e.g. `claude-code-main`. Up to 64 characters. The profile id is derived from it: lowercase, with anything other than letters, digits, `_` and `-` replaced by `-`. Duplicate ids are rejected with `AGENT_EXISTS`. |
| **Bound workspaces** | Tick the workspaces this agent may touch. A binding is effective immediately; the policy is the only gate. |

**Create + issue token** creates the profile and shows the token. You can copy it now, or **Reveal** and copy it later from the **Agent token** section on the agent page — it is stored encrypted for the local user. Use **Rotate** there to issue a new token; the old one stops working immediately. Use **Done** to close the form.

New agents default to a read-only policy per bound workspace: `prod-read` with policy environment `prod` when the workspace's environment is Production (`prod`), otherwise `read-analytics` with policy environment `dev`.

## Create an agent via the API

Every `/api/*` route except `/api/auth/*` requires the local session cookie, so sign in first:

```bash
curl -c cookies.txt -X POST http://127.0.0.1:3101/api/auth/login \
  -H 'Content-Type: application/json' -d '{"password":"<your password>"}'
curl -b cookies.txt -X POST http://127.0.0.1:3101/api/agents \
  -H 'Content-Type: application/json' \
  -d '{"name":"claude-code-main","workspaceIds":["<workspace-id>"]}'
# -> {"agent": {...}, "token": "querydeck_..."}
curl -b cookies.txt http://127.0.0.1:3101/api/agents/<agent-id>/token
# -> {"token": "querydeck_..."}
curl -b cookies.txt -X POST http://127.0.0.1:3101/api/agents/<agent-id>/token/rotate
# -> {"token": "querydeck_..."}  (previous token stops working)
```

## The agent page

Selecting an agent shows:

- **Agent token** — masked by default; **Reveal**, **Copy** or **Rotate** the token (legacy agents created before encrypted token storage must be rotated once to make the token revealable).
- **Effective access** — the computed permissions and limits for each bound workspace.
- **Workspaces** — change the bound workspaces and save.
- **Policy** — choose a bound workspace and edit its operations, limits and elevated envelope, in form or JSON.
- **Actions** — **Revoke**, **Reactivate** and **Delete**.

## Revoke, reactivate, delete

- **Revoke** stops the token immediately: further MCP calls get `401` and are logged as blocked. Bindings and policies are kept.
- **Reactivate** clears the revocation flag — the same token works again, with the same bindings and policies.
- **Delete** removes the profile, its bindings, policies, policy versions and elevation grants for good. The token stops working; audit log rows are kept.

## Binding rules

- An agent sees only its bound workspaces; `list_workspaces` returns `{ id, name, engine }` for them and never credentials.
- Tool visibility is engine-scoped: bound to PostgreSQL shows `sql_*` tools, bound to MongoDB shows `mongo_*` tools, both shows both. The MCP client fetches the tool list when it connects, so reload or reconnect it after changing bindings. Visibility is not authorization — binding and policy are re-checked on every call.
