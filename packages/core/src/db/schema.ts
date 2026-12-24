// Canonical app database schema (fresh installs). All tables and indexes are created
// here; additive columns for existing local databases are handled in `openDb`.
// `openDb` enables `PRAGMA foreign_keys = ON`, so child rows are removed by the FKs below.
export const SCHEMA = `
  CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    engine TEXT NOT NULL CHECK(engine IN ('postgres','mongodb')),
    environment TEXT NOT NULL DEFAULT 'dev' CHECK(environment IN ('dev','staging','prod')),
    connection_uri_enc TEXT,
    replica_uri_enc TEXT,
    tls_config_enc TEXT,
    ssl_mode TEXT NOT NULL DEFAULT 'prefer',
    connect_timeout_ms INTEGER,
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
    summary TEXT,
    target TEXT,
    filter_hash TEXT,
    rows INTEGER,
    deny_reason TEXT,
    rule TEXT,
    break_glass INTEGER NOT NULL DEFAULT 0,
    query_text_mode TEXT,
    query_id TEXT,
    cost_estimate REAL,
    detail_json TEXT,
    prev_hash TEXT,
    row_hash TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_log_ts ON query_log(ts DESC);
  CREATE INDEX IF NOT EXISTS idx_log_actor ON query_log(actor_id);
  CREATE INDEX IF NOT EXISTS idx_log_status ON query_log(status);
  CREATE INDEX IF NOT EXISTS idx_log_policy ON query_log(policy_decision);
  CREATE INDEX IF NOT EXISTS idx_log_workspace ON query_log(workspace_id);
  CREATE INDEX IF NOT EXISTS idx_log_query_id ON query_log(query_id);
  CREATE INDEX IF NOT EXISTS idx_log_actor_status_ts ON query_log(actor_id, status, ts);

  CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    token_enc TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at TEXT
  );

  CREATE TABLE IF NOT EXISTS agent_workspaces (
    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    target TEXT NOT NULL DEFAULT 'primary' CHECK(target IN ('primary','replica')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (agent_id, workspace_id)
  );

  CREATE TABLE IF NOT EXISTS agent_policies (
    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    policy_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (agent_id, workspace_id)
  );

  CREATE TABLE IF NOT EXISTS policy_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    policy_json TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT 'local',
    note TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_policy_versions ON policy_versions(agent_id, workspace_id, id DESC);

  -- Self-service elevation grants, minted from the policy's elevated envelope.
  CREATE TABLE IF NOT EXISTS elevation_grants (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    ops_json TEXT NOT NULL,
    scopes_json TEXT NOT NULL,
    granted_by TEXT NOT NULL DEFAULT 'local',
    granted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    revoked_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_grants_active ON elevation_grants(agent_id, workspace_id, expires_at);

  CREATE TABLE IF NOT EXISTS saved_views (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    engine TEXT NOT NULL CHECK(engine IN ('postgres','mongodb')),
    sql TEXT,
    db TEXT,
    collection TEXT,
    pipeline_json TEXT,
    params_json TEXT NOT NULL DEFAULT '[]',
    shared_agent_ids_json TEXT NOT NULL DEFAULT '[]',
    owner_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(workspace_id, name),
    CHECK (
      (engine = 'postgres' AND sql IS NOT NULL AND db IS NULL AND collection IS NULL AND pipeline_json IS NULL)
      OR
      (engine = 'mongodb' AND sql IS NULL AND db IS NOT NULL AND collection IS NOT NULL AND pipeline_json IS NOT NULL)
    )
  );

  -- Personal (human-only) saved queries: reusable editor snippets per workspace.
  -- Agents never see this table; the UI replays a definition into the editor.
  CREATE TABLE IF NOT EXISTS saved_queries (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    engine TEXT NOT NULL CHECK(engine IN ('postgres','mongodb')),
    name TEXT NOT NULL,
    description TEXT,
    definition_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(workspace_id, name)
  );
  CREATE INDEX IF NOT EXISTS idx_saved_queries_workspace ON saved_queries(workspace_id, updated_at DESC);

  -- Truncated-result continuation pages. Temporary data, cleaned by expiry.
  CREATE TABLE IF NOT EXISTS result_pages (
    query_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    actor_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    row_count INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    scopes_json TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (query_id, seq)
  );
  CREATE INDEX IF NOT EXISTS idx_result_pages_expiry ON result_pages(expires_at);

  CREATE TABLE IF NOT EXISTS policy_alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    kind TEXT NOT NULL,
    agent_id TEXT,
    workspace_id TEXT,
    detail_json TEXT NOT NULL,
    acknowledged INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_alerts_ts ON policy_alerts(ts DESC);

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
  CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS schema_layouts (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    engine TEXT NOT NULL CHECK(engine IN ('postgres','mongodb')),
    scope TEXT NOT NULL,
    positions_json TEXT NOT NULL,
    viewport_json TEXT NOT NULL DEFAULT '{}',
    hidden_nodes_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (workspace_id, engine, scope)
  );
`;
