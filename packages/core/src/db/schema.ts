export const SCHEMA = `
  CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    engine TEXT NOT NULL CHECK(engine IN ('postgres','mongodb')),
    connection_uri_enc TEXT,
    ssl_mode TEXT NOT NULL DEFAULT 'prefer',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS query_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    duration_ms INTEGER,
    actor_type TEXT NOT NULL CHECK(actor_type IN ('human','agent','system')),
    actor_id TEXT NOT NULL,
    workspace_id TEXT,
    operation TEXT NOT NULL,
    policy_decision TEXT NOT NULL CHECK(policy_decision IN ('allowed','blocked','n/a')),
    status TEXT NOT NULL CHECK(status IN ('success','failure','blocked')),
    summary TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_log_ts ON query_log(ts DESC);
  CREATE INDEX IF NOT EXISTS idx_log_actor ON query_log(actor_id);
  CREATE INDEX IF NOT EXISTS idx_log_status ON query_log(status);
  CREATE INDEX IF NOT EXISTS idx_log_policy ON query_log(policy_decision);
  CREATE INDEX IF NOT EXISTS idx_log_workspace ON query_log(workspace_id);
  CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at TEXT
  );
  CREATE TABLE IF NOT EXISTS agent_workspaces (
    agent_id TEXT NOT NULL REFERENCES agents(id),
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    PRIMARY KEY (agent_id, workspace_id)
  );
  CREATE TABLE IF NOT EXISTS agent_policies (
    agent_id TEXT NOT NULL REFERENCES agents(id),
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    policy_json TEXT NOT NULL,
    PRIMARY KEY (agent_id, workspace_id)
  );
  CREATE TABLE IF NOT EXISTS app_user (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    password_hash TEXT NOT NULL,
    must_change INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login TEXT
  );
  CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`;
