A workspace is one database connection — PostgreSQL or MongoDB. Open **New workspace** from the home page, the workspace selector in the top bar, or the workspace menu.

## What to put in each field

| Field | What to put in |
| --- | --- |
| **Name** | Any label you recognize, e.g. `Local Postgres` or `Prod analytics`. Up to 100 characters. |
| **Engine** | `PostgreSQL` or `MongoDB`. Fixed after creation. |
| **Environment** | `Development` (default), `Staging` or `Production (agents get read-only access)`. Production makes newly created agents default to the `prod-read` preset. |
| **SSL / TLS** | `Disable (local)`, `Prefer (auto)` (default) or `Require (cloud)`. The dialog notes that cloud databases (Neon/Atlas/RDS) need **Require** and local Postgres works with **Disable**. |
| **Connection URI** | The full URI including the password: `postgres://user:pass@host:5432/db` or `mongodb://user:pass@host:27017/db` (or `mongodb+srv://…`). The new-workspace dialog pre-fills a local Postgres example. |
| **Read replica URI** | Optional. Help text: agents bound with the replica target use this URI for reads when configured; writes stay on the primary. |
| **Test connection** | Tries the connection string and SSL mode currently in the dialog before saving and reports the host/version or the driver error inline. |
| **Save credentials (encrypted)** | Checked by default: the URI is encrypted at rest. Unchecked keeps the URI in server memory only for this session — it is never written to disk and is lost on restart. |
| **Connect timeout (ms, optional)** | Per-workspace connection timeout between 1000 and 120000 ms. Empty uses the driver default (10 seconds). |

## Connection URI rules

- PostgreSQL accepts `postgres://` and `postgresql://`; MongoDB accepts `mongodb://` and `mongodb+srv://`.
- Multi-host PostgreSQL URIs (`postgres://u:p@h1:5432,h2:5432/db`) are supported.
- The scheme is validated on the client; full parsing and percent-decoding happen server-side.
- The URI is encrypted at rest (unless **Save credentials** is unchecked, in which case it stays in memory only) and never written to the query log. Agents never see it — they only receive a QueryDeck agent token.
- In the edit dialog the saved URI (including password) is shown in plain text in the connection string field so it can be edited directly.

## After creating

The workspace appears in the workspace selector and on the home page. Selecting it opens its data browser: the explorer on the left lists schemas and tables (PostgreSQL) or databases and collections (MongoDB).
