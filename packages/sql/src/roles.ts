// Database-native enforcement (spec §10): restricted PostgreSQL role generation.
// Application policy alone is not a boundary — a policy bug must never become a write
// when the underlying role cannot write. Run the returned SQL with *your* admin creds.
export function generatePgReadOnlyRole(username: string, dbName: string, schema = "public"): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]{2,62}$/.test(username)) throw new Error("username must be a valid identifier");
  return `-- DBHub read-only role for agents (run as superuser in ${dbName})
CREATE ROLE ${username} LOGIN PASSWORD 'CHANGE_ME';
GRANT CONNECT ON DATABASE ${dbName} TO ${username};
GRANT USAGE ON SCHEMA ${schema} TO ${username};
GRANT SELECT ON ALL TABLES IN SCHEMA ${schema} TO ${username};
GRANT SELECT ON ALL SEQUENCES IN SCHEMA ${schema} TO ${username};
ALTER DEFAULT PRIVILEGES IN SCHEMA ${schema} GRANT SELECT ON TABLES TO ${username};
-- Writes are intentionally NOT granted. If an agent can reach raw creds elsewhere it can bypass DBHub
-- (see docs/SECURITY.md) — keep the admin URI out of the agent's reach.`;
}

export function generatePgWriteRole(username: string, dbName: string, schema = "public"): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]{2,62}$/.test(username)) throw new Error("username must be a valid identifier");
  return `-- DBHub scoped-write role (run as superuser in ${dbName})
CREATE ROLE ${username} LOGIN PASSWORD 'CHANGE_ME';
GRANT CONNECT ON DATABASE ${dbName} TO ${username};
GRANT USAGE ON SCHEMA ${schema} TO ${username};
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${schema} TO ${username};
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${schema} TO ${username};
-- No DDL. No other schemas.`;
}
