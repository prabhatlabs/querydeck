// Agent policy model (v2). Clean break from the v1 shape: every field is present on
// a resolved policy, but the Zod schema supplies safe defaults so partial payloads
// (and future sections) validate without ever failing open.
//
// Design rules:
// - Engine-specific controls live in `sql` / `mongo`; shared controls live in `controls`.
// - `operations` stays the operation matrix evaluated by eval{Sql,Mongo}Operation.
// - Everything here is user-authored intent. Hard ceilings are applied at runtime in
//   @querydeck/core (limits/service.ts) — a policy can only ever lower them.
// - Defaults are read-only and deny writes/DDL/admin.

export type PolicyPreset = "read-analytics" | "support-lookup" | "ops-write" | "prod-read" | "custom";
export type PolicyEnvironment = "dev" | "staging" | "prod";
export type MaskingMode = "off" | "redact" | "hash" | "partial";
export type QueryTextMode = "full" | "hash" | "redact";
export type TruncationMode = "marker" | "resume" | "deny";
export type ReturningMode = "none" | "filtered" | "all";
export type EmptyFilterMode = "allow" | "deny";
export type AggregateMode = "allowlist" | "denylist";
export type MongoReadPreference = "primary" | "secondary" | "secondaryPreferred" | "nearest";

export type SqlOperation = "read" | "insert" | "update" | "delete" | "ddl";
export type MongoOperation =
  "find" | "aggregate" | "count" | "estimatedCount" | "distinct" | "describe" | "insert" | "update" | "delete";

// --- Shared controls (both engines) -------------------------------------------------

export interface DangerousControls {
  /** Export endpoints / tools. Off unless explicitly granted. */
  export: boolean;
  /** Unbounded scans (empty filters, SELECT without WHERE on large tables). */
  fullScan: boolean;
  /** Cross-collection / cross-database reads. */
  crossCollection: boolean;
}

/**
 * Unqualified references to these relations resolve to system catalogs: `pg_*`
 * names are reserved by PostgreSQL for catalogs, and the information_schema
 * views below are catalog metadata. Used to classify unqualified references
 * (which otherwise bypass schema-scoped system protection) and for defense in
 * depth in object allow/deny evaluation.
 */
export const INFORMATION_SCHEMA_TABLES: ReadonlySet<string> = new Set([
  "applicable_roles",
  "attributes",
  "character_sets",
  "check_constraints",
  "column_domain_usage",
  "column_privileges",
  "column_udt_usage",
  "columns",
  "constraint_column_usage",
  "constraint_table_usage",
  "domains",
  "element_types",
  "enabled_roles",
  "foreign_column_options",
  "foreign_columns",
  "foreign_data_table_usage",
  "foreign_data_wrapper_options",
  "foreign_data_wrappers",
  "foreign_server_options",
  "foreign_servers",
  "foreign_table_options",
  "foreign_tables",
  "information_schema_catalog_name",
  "key_column_usage",
  "parameters",
  "referential_constraints",
  "role_column_grants",
  "role_table_grants",
  "role_usage_grants",
  "role_udt_grants",
  "routine_columns",
  "routine_privileges",
  "routines",
  "schemata",
  "sql_features",
  "sql_implementation_info",
  "sql_languages",
  "sql_packages",
  "sql_parts",
  "sql_sizing",
  "sql_special_characters",
  "table_constraints",
  "table_privileges",
  "tables",
  "triggers",
  "udt_privileges",
  "usage_privileges",
  "user_defined_types",
  "user_privileges",
  "view_column_usage",
  "view_routine_usage",
  "view_table_usage",
  "views",
]);

/** True when an unqualified table name denotes a PostgreSQL system catalog relation. */
export function isSystemCatalogTable(name: string): boolean {
  const n = name.toLowerCase();
  return n.startsWith("pg_") || INFORMATION_SCHEMA_TABLES.has(n);
}

export interface ObjectControls {
  databasesAllow: string[];
  schemasAllow: string[];
  tablesAllow: string[];
  tablesDeny: string[];
  /** Deny PostgreSQL system catalogs and Mongo admin/config/local by default. */
  systemDeny: boolean;
  /** Only expose views (SQL) / views (Mongo). */
  viewOnly: boolean;
  systemCollectionsDeny: boolean;
  cappedCollectionsDeny: boolean;
}

export interface FieldRule {
  mode?: MaskingMode;
  allow?: Record<string, string[]>;
  deny?: Record<string, string[]>;
}

export interface FieldControls {
  secretPatterns: string[];
  mode: MaskingMode;
  allow: Record<string, string[]>;
  deny: Record<string, string[]>;
  perOperation: Record<string, FieldRule>;
  forbidSelectStar: boolean;
  forbidEmptyProjection: boolean;
}

export interface RowControls {
  /** Parameterized predicates injected into every structured read/write. */
  mandatoryFilters: string[];
  /** Always-added safe filters (e.g. "deleted_at IS NULL"). */
  defaultFilters: string[];
  /** Reject reads/writes older than N days unless elevated. null = no cap. */
  maxAgeDays: number | null;
  /** Optional PII classification: table/collection -> field paths. */
  piiClasses: Record<string, string[]>;
}

export interface ResultControls {
  requirePagination: boolean;
  autoInjectLimit: boolean;
  truncation: TruncationMode;
  /** Planner/execution docs budget. null = no gate. */
  maxEstimatedCost: number | null;
  maxJsonDepth: number;
  maxBsonBytes: number;
}

export interface RateControls {
  perMinute: number;
  perOperation: Record<string, number>;
  concurrent: number;
}

export interface AuditControls {
  queryText: QueryTextMode;
  alerts: { denySpike: number; prodWrite: boolean; largeScan: boolean };
}

export interface ViewControls {
  /** Allow the agent to create/update/delete its own saved views in this workspace. */
  manage: boolean;
}

export interface PolicyControls {
  dangerous: DangerousControls;
  objects: ObjectControls;
  fields: FieldControls;
  rows: RowControls;
  results: ResultControls;
  rate: RateControls;
  audit: AuditControls;
  views: ViewControls;
}

// --- Engine-specific controls -------------------------------------------------------

export interface SqlControls {
  statements: {
    multi: boolean;
    maxJoins: number;
    joinTypes: Array<"inner" | "left" | "right" | "full" | "cross">;
    maxSubqueries: number;
    maxCteDepth: number;
    recursiveCte: boolean;
    forUpdate: boolean;
    selectInto: boolean;
    explainAnalyze: boolean;
  };
  /** DDL statements allowed when operations.ddl is true (e.g. "CREATE INDEX CONCURRENTLY"). */
  ddlAllow: string[];
  performance: {
    idleInTransactionMs: number;
    maxCost: number | null;
    seqScanGuard: boolean;
    largeTableRows: number;
    workMemMb: number;
    parallelWorkers: number;
    searchPath: string[];
    killLongQueries: boolean;
  };
  writes: {
    structuredOnly: boolean;
    maxAffectedRows: number;
    returning: ReturningMode;
    upsert: boolean;
    softDeleteField: string | null;
    truncate: boolean;
  };
}

export interface MongoControls {
  find: {
    emptyFilter: EmptyFilterMode;
    maxDepth: number;
    maxFilterKeys: number;
    operatorAllow: string[];
    sortAllow: string[];
    requireIndexedEquality: boolean;
    indexRequiredAbove: number;
    requireHint: boolean;
    allowDiskUse: boolean;
    readPreference: MongoReadPreference;
  };
  aggregate: {
    mode: AggregateMode;
    stagesAllow: string[];
    stagesDeny: string[];
    maxStages: number;
    forceTerminalLimit: boolean;
    lookup: { enabled: boolean; maxDepth: number; collectionsAllow: string[] };
    facet: { enabled: boolean; maxBranches: number };
  };
  count: { estimated: boolean; distinct: boolean };
  describe: { sampleSize: number; profile: MaskingMode; indexMetadata: boolean; stats: boolean };
  writes: {
    maxMatched: number;
    maxModified: number;
    updateOpsAllow: string[];
    replacement: boolean;
    upsert: boolean;
    multi: boolean;
    softDeleteField: string | null;
    collectionPatterns: string[];
    requiredFields: Record<string, string[]>;
  };
  admin: {
    transactions: boolean;
    changeStreams: boolean;
    indexes: boolean;
    gridfs: boolean;
    users: boolean;
    dropDatabase: boolean;
    renameCollection: boolean;
  };
}

export interface ElevatedScope {
  schema?: string;
  table?: string;
  db?: string;
  collection?: string;
}

export interface ElevatedControls {
  /**
   * Self-service elevation envelope. When enabled, an agent may request the
   * operations listed in `ops` — bounded by `scopes` and expiring after
   * `ttlSeconds` — WITHOUT a human decision. The policy is the only gate;
   * there is no approval queue.
   */
  enabled: boolean;
  /** Maximum lifetime of a self-granted elevation. */
  ttlSeconds: number;
  /** Operations the agent may elevate to (e.g. "insert", "delete", "export"). */
  ops: string[];
  /** Objects the elevation is limited to. Empty = whole workspace. */
  scopes: ElevatedScope[];
}

export interface SqlScope {
  scope: "workspace" | "schema" | "table";
  schema?: string;
  table?: string;
  operations: SqlPolicy["operations"];
}

export interface MongoScope {
  scope: "workspace" | "db" | "collection";
  db?: string;
  collection?: string;
  operations: MongoPolicy["operations"];
}

export interface SqlLimits {
  maxRows: number;
  maxBytes: number;
  timeoutMs: number;
  maxPageSize: number;
}

export interface MongoLimits {
  maxDocs: number;
  maxBytes: number;
  timeoutMs: number;
  maxPageSize: number;
}

export interface SqlPolicy {
  version: 2;
  preset: PolicyPreset;
  environment: PolicyEnvironment;
  operations: { read: boolean; insert: boolean; update: boolean; delete: boolean; ddl: boolean };
  limits: SqlLimits;
  scopes?: SqlScope[];
  controls: PolicyControls;
  sql: SqlControls;
  elevated: ElevatedControls;
}

export interface MongoPolicy {
  version: 2;
  preset: PolicyPreset;
  environment: PolicyEnvironment;
  operations: {
    find: boolean;
    aggregate: boolean;
    count: boolean;
    estimatedCount: boolean;
    distinct: boolean;
    describe: boolean;
    insert: boolean;
    update: boolean;
    delete: boolean;
  };
  limits: MongoLimits;
  scopes?: MongoScope[];
  controls: PolicyControls;
  mongo: MongoControls;
  elevated: ElevatedControls;
}

export type AgentPolicy = SqlPolicy | MongoPolicy;

// --- Defaults -----------------------------------------------------------------------

export const DEFAULT_DANGEROUS: DangerousControls = {
  export: false,
  fullScan: false,
  crossCollection: false,
};

export const DEFAULT_OBJECTS: ObjectControls = {
  databasesAllow: [],
  schemasAllow: [],
  tablesAllow: [],
  tablesDeny: [],
  systemDeny: true,
  viewOnly: false,
  systemCollectionsDeny: true,
  cappedCollectionsDeny: true,
};

export const DEFAULT_FIELDS: FieldControls = {
  secretPatterns: [
    "password",
    "recoverablepassword",
    "token",
    "secret",
    "apikey",
    "api_key",
    "privatekey",
    "private_key",
  ],
  mode: "redact",
  allow: {},
  deny: {},
  perOperation: {},
  forbidSelectStar: false,
  forbidEmptyProjection: false,
};

export const DEFAULT_ROWS: RowControls = {
  mandatoryFilters: [],
  defaultFilters: [],
  maxAgeDays: null,
  piiClasses: {},
};

export const DEFAULT_RESULTS: ResultControls = {
  requirePagination: false,
  autoInjectLimit: false,
  truncation: "marker",
  maxEstimatedCost: null,
  maxJsonDepth: 64,
  maxBsonBytes: 16_000_000,
};

export const DEFAULT_RATE: RateControls = {
  perMinute: 120,
  perOperation: {},
  concurrent: 2,
};

export const DEFAULT_AUDIT: AuditControls = {
  queryText: "full",
  alerts: { denySpike: 0, prodWrite: true, largeScan: false },
};

export const DEFAULT_VIEWS: ViewControls = {
  manage: false,
};

export const DEFAULT_CONTROLS: PolicyControls = {
  dangerous: DEFAULT_DANGEROUS,
  objects: DEFAULT_OBJECTS,
  fields: DEFAULT_FIELDS,
  rows: DEFAULT_ROWS,
  results: DEFAULT_RESULTS,
  rate: DEFAULT_RATE,
  audit: DEFAULT_AUDIT,
  views: DEFAULT_VIEWS,
};

export const DEFAULT_SQL_CONTROLS: SqlControls = {
  statements: {
    multi: false,
    maxJoins: 5,
    joinTypes: ["inner", "left", "right", "full"],
    maxSubqueries: 3,
    maxCteDepth: 3,
    recursiveCte: false,
    forUpdate: false,
    selectInto: false,
    explainAnalyze: false,
  },
  ddlAllow: [],
  performance: {
    idleInTransactionMs: 10_000,
    maxCost: null,
    seqScanGuard: false,
    largeTableRows: 500_000,
    workMemMb: 32,
    parallelWorkers: 2,
    searchPath: [],
    killLongQueries: false,
  },
  writes: {
    structuredOnly: true,
    maxAffectedRows: 100,
    returning: "all",
    upsert: false,
    softDeleteField: null,
    truncate: false,
  },
};

export const DEFAULT_MONGO_CONTROLS: MongoControls = {
  find: {
    emptyFilter: "allow",
    maxDepth: 32,
    maxFilterKeys: 100,
    operatorAllow: [],
    sortAllow: [],
    requireIndexedEquality: false,
    indexRequiredAbove: 500_000,
    requireHint: false,
    allowDiskUse: false,
    readPreference: "primary",
  },
  aggregate: {
    mode: "denylist",
    stagesAllow: [],
    stagesDeny: [],
    maxStages: 50,
    forceTerminalLimit: true,
    lookup: { enabled: false, maxDepth: 1, collectionsAllow: [] },
    facet: { enabled: true, maxBranches: 10 },
  },
  count: { estimated: true, distinct: true },
  describe: { sampleSize: 10, profile: "redact", indexMetadata: true, stats: true },
  writes: {
    maxMatched: 1,
    maxModified: 1,
    updateOpsAllow: [
      "$set",
      "$unset",
      "$inc",
      "$mul",
      "$min",
      "$max",
      "$currentDate",
      "$setOnInsert",
      "$push",
      "$addToSet",
    ],
    replacement: false,
    upsert: false,
    multi: false,
    softDeleteField: null,
    collectionPatterns: [],
    requiredFields: {},
  },
  admin: {
    transactions: false,
    changeStreams: false,
    indexes: false,
    gridfs: false,
    users: false,
    dropDatabase: false,
    renameCollection: false,
  },
};

export const DEFAULT_ELEVATED: ElevatedControls = {
  enabled: false,
  ttlSeconds: 900,
  ops: [],
  scopes: [],
};

export const DEFAULT_SQL_POLICY: SqlPolicy = {
  version: 2,
  preset: "read-analytics",
  environment: "dev",
  operations: { read: true, insert: false, update: false, delete: false, ddl: false },
  limits: { maxRows: 1000, maxBytes: 5_000_000, timeoutMs: 30_000, maxPageSize: 500 },
  controls: DEFAULT_CONTROLS,
  sql: DEFAULT_SQL_CONTROLS,
  elevated: DEFAULT_ELEVATED,
};

export const DEFAULT_MONGO_POLICY: MongoPolicy = {
  version: 2,
  preset: "read-analytics",
  environment: "dev",
  operations: {
    find: true,
    aggregate: true,
    count: true,
    estimatedCount: true,
    distinct: true,
    describe: true,
    insert: false,
    update: false,
    delete: false,
  },
  limits: { maxDocs: 1000, maxBytes: 5_000_000, timeoutMs: 30_000, maxPageSize: 500 },
  controls: DEFAULT_CONTROLS,
  mongo: DEFAULT_MONGO_CONTROLS,
  elevated: DEFAULT_ELEVATED,
};

// --- Presets ------------------------------------------------------------------------

export type PolicyPresetName = Exclude<PolicyPreset, "custom">;

/** Safe starting points surfaced in the UI; applied by applyPolicyPreset. */
export const POLICY_PRESET_NAMES: PolicyPresetName[] = ["read-analytics", "support-lookup", "ops-write", "prod-read"];

export const POLICY_PRESET_LABELS: Record<PolicyPresetName, string> = {
  "read-analytics": "Read analytics (read only, bounded)",
  "support-lookup": "Support lookup (read only, 90-day window)",
  "ops-write": "Ops write (insert/update, no delete/DDL)",
  "prod-read": "Prod read (read only, tight limits)",
};

const READ_ONLY_SQL: SqlPolicy["operations"] = {
  read: true,
  insert: false,
  update: false,
  delete: false,
  ddl: false,
};

const READ_ONLY_MONGO: MongoPolicy["operations"] = {
  find: true,
  aggregate: true,
  count: true,
  estimatedCount: true,
  distinct: true,
  describe: true,
  insert: false,
  update: false,
  delete: false,
};

/**
 * THE preset definition. The server seeds policies with it and the UI applies it,
 * so what the user clicks is exactly what gets stored and enforced.
 */
export function applyPolicyPreset(
  base: AgentPolicy,
  preset: PolicyPresetName,
  environment: PolicyEnvironment = base.environment,
): AgentPolicy {
  const next = structuredClone(base);
  next.preset = preset;
  next.environment = environment;

  if (isSqlPolicy(next)) {
    applySqlPreset(next, preset);
    return next;
  }
  applyMongoPreset(next, preset);
  return next;
}

function applySqlPreset(policy: SqlPolicy, preset: PolicyPresetName): void {
  const readOnly = READ_ONLY_SQL;
  if (preset === "read-analytics") {
    policy.operations = readOnly;
    return;
  }
  if (preset === "support-lookup") {
    policy.controls.rows.maxAgeDays = 90;
    policy.controls.fields.mode = "partial";
    policy.operations = readOnly;
    return;
  }
  if (preset === "ops-write") {
    policy.operations = { ...readOnly, insert: true, update: true };
    policy.sql.writes.maxAffectedRows = 25;
    return;
  }
  // prod-read: read only, tighter limits, slower rate, no export.
  policy.environment = "prod";
  policy.limits = { ...policy.limits, maxRows: 500, maxPageSize: 100, timeoutMs: 15_000 };
  policy.controls.rate.perMinute = 60;
  policy.controls.dangerous.export = false;
  policy.operations = readOnly;
}

function applyMongoPreset(policy: MongoPolicy, preset: PolicyPresetName): void {
  const readOnly = READ_ONLY_MONGO;
  if (preset === "read-analytics") {
    policy.operations = readOnly;
    return;
  }
  if (preset === "support-lookup") {
    policy.controls.rows.maxAgeDays = 90;
    policy.controls.fields.mode = "partial";
    policy.operations = readOnly;
    return;
  }
  if (preset === "ops-write") {
    policy.operations = { ...readOnly, aggregate: false, insert: true, update: true };
    policy.mongo.writes.maxMatched = 25;
    policy.mongo.writes.maxModified = 25;
    return;
  }
  // prod-read: read only, tighter limits, slower rate, no export.
  policy.environment = "prod";
  policy.limits = { ...policy.limits, maxDocs: 500, maxPageSize: 100, timeoutMs: 15_000 };
  policy.controls.rate.perMinute = 60;
  policy.controls.dangerous.export = false;
  policy.operations = readOnly;
}

/** Convenience: is this policy a SQL policy? (Discriminates by engine-specific section.) */
export function isSqlPolicy(policy: AgentPolicy): policy is SqlPolicy {
  return "sql" in policy;
}
