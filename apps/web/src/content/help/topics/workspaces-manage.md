## Test a connection

From a workspace's menu choose **Test connection** to try a fresh connection attempt with the stored URI. The result appears as a toast — `Connection OK — <user> · <version>` on success, or the driver error on failure; no latency is shown and there is no dialog field for typing a different URI. The **DB** status chip in the top bar checks the workspace with **ping** on its pooled connection (first immediately, then every 30 seconds) and shows whether the database is currently connected.

## Edit a workspace

Open the workspace menu → **Edit workspace**.

- **Name**, **environment** and **SSL/TLS** can always be changed.
- **Engine** is immutable after creation.
- The connection URI shows the password as `••••`; the eye button reveals or hides it. Leave the **Connection URI** untouched to keep the stored one; editing the masked URI without changing the password also keeps the stored password.
- **Read replica URI** can be set or replaced (the placeholder says stored — leave blank to keep). The edit dialog cannot clear an existing replica URI; the REST API clears it by sending an empty string.

## Delete a workspace

Workspace menu → **Delete**. The confirmation notes that the underlying database is untouched. Deleting removes the workspace row and its workspace-scoped records — `agent_policies`, `agent_workspaces`, `saved_views` and `schema_layouts`. **Query log** rows and `policy_alerts` are kept for the audit trail.

## Encryption at rest

Connection URIs (primary and replica) are encrypted with AES-256-GCM using a key from:

- the `QUERYDECK_PASSPHRASE` environment variable when it is set (shown as environment-managed; the Settings rotation button is disabled and calling the rotation API returns `ENV_MANAGED_KEY`), otherwise
- an app-managed key file at `~/.querydeck/key.json` (or `QUERYDECK_KEY_PATH`), created automatically, or
- a built-in development key if no key file can be created.

**Settings → Encryption** shows where the key currently comes from and its path. The **Change encryption key** button opens the rotation dialog (new key at least 8 characters, entered twice); all stored primary and replica URIs are re-encrypted with the new key.
