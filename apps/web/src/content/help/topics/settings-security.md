## Encryption at rest

Saved workspace connection URIs (primary and read replica) are encrypted with AES-256-GCM. The key comes from:

- the `QUERYDECK_PASSPHRASE` environment variable when set — the Settings page then shows the key as environment-managed and disables the **Change encryption key** button (calling the rotation API directly returns `ENV_MANAGED_KEY`),
- an app-managed key file at `~/.querydeck/key.json` (or `QUERYDECK_KEY_PATH` when set), created automatically on first use, or
- a built-in development key if no key file can be created.

**Settings → Encryption** shows the key source and path, and its **Change encryption key** button opens a dialog asking for a new key (at least 8 characters, entered twice). Every stored primary and replica connection URI is re-encrypted under the new key, and the dialog reports how many workspaces were re-encrypted. The key file keeps the old key as a fallback until the database update commits, so a failed rotation cannot lock you out.

## Password and session

- **Settings → Password → Change password** asks for the current password and the new password (at least 8 characters, entered twice).
- While the account still uses the default password (`admin@123`), the app opens a forced **Change password** dialog after login; it cannot be dismissed until the password is changed.
- Changing the password revokes every other signed-in session; the current session stays valid.
- Sessions expire after 7 days. The session cookie is `HttpOnly`, `SameSite=Lax` and `Path=/`.
- **Settings → Session → Log out** ends the browser session and returns you to the login page.

## Database-native enforcement (defense in depth)

The workspace menu's **Role script** dialog generates a least-privilege database role script — read-only or write mode — for PostgreSQL or MongoDB. QueryDeck never executes it: an admin runs it with their own database credentials and connects QueryDeck through that restricted role. Even if a QueryDeck policy were misconfigured, the database would still refuse the operation.

## Limits of the model

- QueryDeck runs locally and trusts the local machine; the session is the only human authentication.
- Policies constrain what QueryDeck sends to the database; the database account QueryDeck connects with is still the final authority.
- Agents never receive connection credentials, and credential-like result fields are redacted from agent output. The human UI keeps full fidelity.
- Agent access starts denied. Writes, DDL, exports, full scans and cross-collection reads each require an explicit grant.
