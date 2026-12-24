Elevated access lets an agent ask for an operation its base policy denies — **when the policy's elevated envelope allows it**. There is no approval queue: the policy is the only gate.

## The envelope

In a workspace's policy, the **Elevated access** section has:

| Field | Meaning |
| --- | --- |
| **Enabled** | Turns self-service elevation on for this agent and workspace |
| **Operations the agent may elevate to** | Operations the agent may request (e.g. `insert`, `delete`, `export`) |
| **TTL** | Maximum lifetime of a grant in seconds (30 – 86400; default 900) |
| **Objects it applies to** | Optional scopes: `schema` / `table` for PostgreSQL, `db` / `collection` for MongoDB. Empty means the whole workspace |

The envelope does not grant anything by itself. An operation that is already allowed needs no elevation; an operation outside the envelope is refused even if requested.

## How an agent uses it

1. The agent calls `request_elevation` with `{ workspace, ops, scopes?, reason?, ttlSeconds? }`. `workspace` is a bound workspace `id` (or its name when it matches exactly one bound workspace), like the other tools.
2. The server checks the request against the envelope: every requested operation must be listed, and the requested scopes must fall within the envelope scopes. `ttlSeconds` is clamped to the envelope's TTL (at least 30 seconds; asking for more does not extend past the envelope).
3. If it fits, a grant is minted immediately and the operation is allowed while the grant is active. Re-requesting the same operations and scopes reuses the live grant; at most 10 active grants are kept per agent and workspace.
4. `list_my_grants` shows the agent its active grants.

Grants expire on their own; the base policy is never modified. Operations performed under a grant are tagged as break-glass in the audit log: the log row stores a `break_glass` flag and a `break_glass` policy alert is raised.

## Managing grants

**Elevated** in the top bar lists active grants with the remaining time. The **Elevated access** page (`/elevation`) lists them all with operations, scopes, agent and workspace, and lets you **Revoke** a grant immediately. Revocation is logged.

The break-glass marker is stored on the audit row's `break_glass` column (`1` when elevated) and raises a `break_glass` policy alert. The Query Log UI surfaces it through the audit row/alert data.
