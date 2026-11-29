// Database-native enforcement (spec §10): restricted PostgreSQL role generation.
// Application policy alone is not a boundary — a policy bug must never become a write
// when the underlying role cannot write. Run the returned SQL with *your* admin creds.
// Every identifier is quoted through the shared helper (the old generator interpolated
// dbName/schema raw — script injection into an admin-run script).
import { quoteIdentifier } from "../ident.js";

function commentSafe(s: string): string {
  return s.replace(/[\r\n]+/g, " ");
}

export function generatePgReadOnlyRole(username: string, dbName: string, schema = "public"): string {
  const role = quoteIdentifier(username);
  const dbq = quoteIdentifier(dbName);
  const schemaq = quoteIdentifier(schema);
  return `-- QueryDeck read-only role for agents (run as superuser in ${commentSafe(dbName)})
CREATE ROLE ${role} LOGIN PASSWORD 'CHANGE_ME';
GRANT CONNECT ON DATABASE ${dbq} TO ${role};
GRANT USAGE ON SCHEMA ${schemaq} TO ${role};
GRANT SELECT ON ALL TABLES IN SCHEMA ${schemaq} TO ${role};
GRANT SELECT ON ALL SEQUENCES IN SCHEMA ${schemaq} TO ${role};
ALTER DEFAULT PRIVILEGES IN SCHEMA ${schemaq} GRANT SELECT ON TABLES TO ${role};
-- Writes are intentionally NOT granted. If an agent can reach raw creds elsewhere it can bypass QueryDeck
-- (see docs/SECURITY.md) — keep the admin URI out of the agent's reach.`;
}

export function generatePgWriteRole(username: string, dbName: string, schema = "public"): string {
  const role = quoteIdentifier(username);
  const dbq = quoteIdentifier(dbName);
  const schemaq = quoteIdentifier(schema);
  return `-- QueryDeck scoped-write role (run as superuser in ${commentSafe(dbName)})
CREATE ROLE ${role} LOGIN PASSWORD 'CHANGE_ME';
GRANT CONNECT ON DATABASE ${dbq} TO ${role};
GRANT USAGE ON SCHEMA ${schemaq} TO ${role};
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${schemaq} TO ${role};
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${schemaq} TO ${role};
-- No DDL. No other schemas.`;
}
