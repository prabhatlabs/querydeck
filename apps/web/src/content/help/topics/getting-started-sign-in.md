QueryDeck has a single local user. The browser holds an HttpOnly session cookie created at login; there is no external identity provider.

## First login

1. Open the app (by default `http://127.0.0.1:3101`, or `http://127.0.0.1:5173` in dev).
2. Enter the initial password shown on the login page — `admin@123` until it is changed.
3. You are signed in as the local user.

The initial-password hint disappears from the login page once you change it. Login attempts are rate-limited to 10 per minute.

## Changing the password

- **Settings → Password → Change password**, or
- the forced dialog shown on first login while the password is still the default.

The new password must be at least 8 characters and is entered twice. The forced dialog cannot be dismissed until the password is changed.

## Session and logout

- The session cookie is `HttpOnly`, `SameSite=Lax`, `Path=/` and scoped to the local origin; closing the tab does not sign you out.
- Sessions expire after 7 days.
- Changing the password revokes every other session; the current session stays valid.
- **Settings → Session → Log out** ends the session and returns you to the login page.

## What the human user can do

The authenticated local user is not restricted by agent policies. Humans get the global server limits (see **Hard limits & environment**), can reveal connection secrets, and manage workspaces, agents, saved views and policies.
