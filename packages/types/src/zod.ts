import { z } from "zod";
import { SQL_VIEW_FILTER_OPS } from "./savedView.js";
import {
  DEFAULT_AUDIT,
  DEFAULT_CONTROLS,
  DEFAULT_DANGEROUS,
  DEFAULT_ELEVATED,
  DEFAULT_FIELDS,
  DEFAULT_MONGO_CONTROLS,
  DEFAULT_OBJECTS,
  DEFAULT_RATE,
  DEFAULT_RESULTS,
  DEFAULT_ROWS,
  DEFAULT_SQL_CONTROLS,
  DEFAULT_VIEWS,
} from "./policy.js";

// Shared identifier primitives (API + MCP tool arguments). Bounded to prevent huge keys.
export const WorkspaceIdSchema = z.string().min(1).max(200);
/**
 * MCP tool argument for workspace selection. The canonical value is the `id` returned by
 * `list_workspaces`; a display name is accepted only when unambiguous. Omit it when the
 * agent has exactly one bound workspace of the tool's engine. Resolution is server-side
 * and never consults workspaces the agent is not bound to.
 */
export const WorkspaceRefSchema = WorkspaceIdSchema.optional().describe(
  "Bound workspace id from list_workspaces (UUID, NOT the display name). A name is accepted only if unambiguous; omit when exactly one bound workspace of this engine exists.",
);
export const IdentifierSchema = z.string().min(1).max(128);
export const SqlTextSchema = z.string().min(1).max(100_000);

export const EngineSchema = z.enum(["postgres", "mongodb"]);
export const SslModeSchema = z.enum(["disable", "prefer", "require"]);
export const SortDirSchema = z.enum(["asc", "desc"]);
export const PolicyDecisionSchema = z.enum(["allowed", "blocked", "n/a"]);
export const RecordStatusSchema = z.enum(["success", "failure", "blocked"]);
export const FilterOperatorSchema = z.enum([
  "contains",
  "equals",
  "not_equals",
  "starts_with",
  "ends_with",
  "is_null",
  "is_not_null",
]);
export const TableFilterSchema = z.object({
  column: z.string().min(1).max(128),
  operator: FilterOperatorSchema,
  value: z.string().max(1000).optional(),
});
export const ExportFormatSchema = z.enum(["csv", "json"]);
export const MongoWriteOpSchema = z.enum(["insert", "update", "delete"]);
export const SqlWriteOpSchema = z.enum(["insert", "update", "delete"]);
export const MongoSortDirSchema = z.union([z.literal(1), z.literal(-1)]);

// Connection URIs: scheme check only. `new URL()` (and zod's .url()) rejects valid
// multi-host URIs like postgres://u:p@h1:5432,h2:5432/db — full parsing/validation
// happens server-side via parseConnectionUri (@querydeck/core), which supports them.
export const ConnectionUriSchema = z
  .string()
  .trim()
  .min(1)
  .refine((v) => /^(postgres(ql)?|mongodb(\+srv)?):\/\/\S+/i.test(v), {
    message: "must be a postgres:// or mongodb:// connection URI",
  });

export const CreateWorkspaceSchema = z.object({
  name: z.string().min(1).max(100),
  engine: EngineSchema,
  environment: z.enum(["dev", "staging", "prod"]).default("dev"),
  connectionUri: ConnectionUriSchema.optional(),
  replicaUri: ConnectionUriSchema.optional(),
  ssl: SslModeSchema.optional(),
});
export const UpdateWorkspaceSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  environment: z.enum(["dev", "staging", "prod"]).optional(),
  connectionUri: ConnectionUriSchema.optional(),
  replicaUri: ConnectionUriSchema.optional(),
  ssl: SslModeSchema.optional(),
});
export const CreateAgentSchema = z.object({
  name: z.string().min(1).max(64),
  workspaceIds: z.array(z.string()).default([]),
});
export const LoginSchema = z.object({ password: z.string().min(1) });
export const ChangePasswordSchema = z.object({ currentPassword: z.string(), newPassword: z.string().min(8) });
export const SqlQuerySchema = z.object({
  workspace: z.string(),
  sql: z.string().min(1).max(100_000),
  explain: z.boolean().optional(),
});
export const MongoFindSchema = z.object({
  workspace: z.string().min(1),
  db: z.string().min(1),
  collection: z.string().min(1),
  filter: z.record(z.unknown()).default({}),
  projection: z.record(z.unknown()).optional(),
  sort: z.record(MongoSortDirSchema).optional(),
  hint: z.record(MongoSortDirSchema).optional(),
  limit: z.number().int().min(1).max(1000).optional(),
  skip: z.number().int().min(0).optional(),
});
export const MongoCountSchema = z.object({
  workspace: z.string().min(1),
  db: z.string().min(1),
  collection: z.string().min(1),
  filter: z.record(z.unknown()).default({}),
});
export const MongoAggregateSchema = z.object({
  workspace: z.string().min(1),
  db: z.string().min(1),
  collection: z.string().min(1),
  pipeline: z.array(z.record(z.unknown())).min(1),
});
export const MongoWriteSchema = z.object({
  workspace: z.string().min(1),
  op: MongoWriteOpSchema,
  db: z.string().min(1),
  collection: z.string().min(1),
  filter: z.record(z.unknown()).optional(),
  document: z.unknown().optional(),
  update: z.unknown().optional(),
});
const MongoCollectionNameSchema = z
  .string()
  .min(1)
  .max(120)
  .refine((name) => !name.includes("\0") && !name.includes("$") && !name.startsWith("system."), {
    message: "invalid collection name",
  });
export const MongoCreateCollectionSchema = z.object({
  workspace: z.string().min(1),
  db: z
    .string()
    .min(1)
    .max(128)
    .refine((name) => !name.includes("\0"), { message: "invalid database name" }),
  collection: MongoCollectionNameSchema,
});
export const MongoDropCollectionSchema = MongoCreateCollectionSchema;
export const SqlWriteSchema = z.object({
  workspace: z.string().min(1),
  op: SqlWriteOpSchema,
  schema: z.string().min(1),
  table: z.string().min(1),
  record: z.record(z.unknown()).optional(),
  set: z.record(z.unknown()).optional(),
  where: z.record(z.unknown()).optional(),
});

const SqlColumnNameSchema = z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, "invalid column name");
const SqlDataTypeSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z_][a-zA-Z0-9_ ]*(\([0-9, ]*\))?$/, "invalid data type");
const SqlDefaultValueSchema = z
  .string()
  .max(512)
  .regex(/^(null|true|false|now\(\)|'(?:[^']|'')*'|[0-9.+-]+)$/i, "invalid default value")
  .nullable();

export const SqlAddColumnSchema = z.object({
  workspace: z.string().min(1),
  schema: z.string().min(1),
  table: z.string().min(1),
  column: SqlColumnNameSchema,
  dataType: SqlDataTypeSchema,
  nullable: z.boolean().optional(),
  defaultValue: SqlDefaultValueSchema.optional(),
});
const SqlCreateTableColumnSchema = z.object({
  name: SqlColumnNameSchema,
  dataType: SqlDataTypeSchema,
  nullable: z.boolean().optional(),
  defaultValue: SqlDefaultValueSchema.optional(),
  primaryKey: z.boolean().optional(),
});
export const SqlCreateTableSchema = z
  .object({
    workspace: z.string().min(1),
    schema: z.string().min(1),
    table: SqlColumnNameSchema,
    columns: z.array(SqlCreateTableColumnSchema).min(1).max(100),
  })
  .refine((value) => new Set(value.columns.map((column) => column.name)).size === value.columns.length, {
    message: "column names must be unique",
    path: ["columns"],
  });
export const SqlDropTableSchema = z.object({
  workspace: z.string().min(1),
  schema: z.string().min(1),
  table: z.string().min(1),
  kind: z.enum(["table", "view"]).optional(),
});

export const SqlEditColumnSchema = z
  .object({
    workspace: z.string().min(1),
    schema: z.string().min(1),
    table: z.string().min(1),
    from: z.string().min(1),
    to: SqlColumnNameSchema.optional(),
    dataType: SqlDataTypeSchema.optional(),
    nullable: z.boolean().optional(),
    defaultValue: SqlDefaultValueSchema.optional(),
  })
  .refine(
    (value) =>
      value.to !== undefined ||
      value.dataType !== undefined ||
      value.nullable !== undefined ||
      value.defaultValue !== undefined,
    { message: "at least one column change is required" },
  );
export const TestWorkspaceSchema = z.object({
  connectionUri: ConnectionUriSchema.optional(),
  ssl: SslModeSchema.optional(),
});
export const RotateEncryptionSchema = z.object({ passphrase: z.string().min(8).max(256) });
export const ThemePaletteSchema = z.enum([
  "amoled",
  "amethyst-haze",
  "bubble-gum",
  "caffeine",
  "claude",
  "claymorphism",
  "clean-slate",
  "cosmic-night",
  "darkmatter",
  "graphite",
  "vercel",
]);
export const BgEffectSchema = z.enum(["none", "bayer-dither"]);
export const UpdateUiPreferencesSchema = z.object({
  palette: ThemePaletteSchema,
  effect: BgEffectSchema,
});
export const LogRetentionSchema = z.enum(["7", "14", "30", "never"]);
export const UpdateLogRetentionSchema = z.object({ retention: LogRetentionSchema });
export const PurgeLogSchema = z
  .object({
    scope: z.enum(["all", "older-than"]),
    days: z.coerce.number().int().min(1).max(3650).optional(),
  })
  .refine((value) => value.scope !== "older-than" || value.days !== undefined, {
    message: "days is required when scope is older-than",
    path: ["days"],
  });
// Query params arrive as strings — coerce numeric fields.
export const DataQuerySchema = z.object({
  workspace: z.string().min(1),
  schema: z.string().min(1),
  table: z.string().min(1),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(100),
  sortBy: z.string().optional(),
  sortDir: SortDirSchema.default("asc"),
  // Sent as a JSON string so a GET request can carry multiple filter rows.
  filters: z
    .string()
    .optional()
    .transform((raw, ctx) => {
      if (!raw) return undefined;
      try {
        const parsed = z.array(TableFilterSchema).max(20).safeParse(JSON.parse(raw));
        if (!parsed.success) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid filters" });
          return z.NEVER;
        }
        return parsed.data;
      } catch {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "filters must be valid JSON" });
        return z.NEVER;
      }
    }),
  filterCol: z.string().optional(),
  filterVal: z.string().optional(),
});
export const SqlExportQuerySchema = z.object({
  workspace: z.string().min(1),
  schema: z.string().min(1),
  table: z.string().min(1),
  format: ExportFormatSchema.default("csv"),
});
export const MongoExportQuerySchema = z.object({
  workspace: z.string().min(1),
  db: z.string().min(1),
  collection: z.string().min(1),
  format: ExportFormatSchema.default("csv"),
});
export const LogQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(50),
  actor: z.string().min(1).optional(),
  status: RecordStatusSchema.optional(),
  policy: PolicyDecisionSchema.optional(),
  workspace: WorkspaceIdSchema.optional(),
});

// --- Engine endpoint query schemas (shared by controllers; no inline re-declarations) ---
export const WorkspaceQuerySchema = z.object({ workspace: z.string().min(1) });
export const SqlTablesQuerySchema = WorkspaceQuerySchema.extend({ schema: z.string().min(1).optional() });
export const SqlDescribeQuerySchema = WorkspaceQuerySchema.extend({
  schema: z.string().min(1),
  table: z.string().min(1),
});
export const SqlSchemaGraphQuerySchema = WorkspaceQuerySchema.extend({ schema: z.string().min(1) });
export const MongoDbQuerySchema = WorkspaceQuerySchema.extend({ db: z.string().min(1) });
export const MongoCollectionQuerySchema = MongoDbQuerySchema.extend({ collection: z.string().min(1) });
export const MongoSchemaGraphQuerySchema = MongoDbQuerySchema;
// Schema canvas layout — one stored layout per workspace + engine + scope
// (Postgres schema name / Mongo database name).
export const SchemaLayoutQuerySchema = WorkspaceQuerySchema.extend({
  engine: EngineSchema,
  scope: z.string().min(1).max(200),
});
export const SchemaViewportSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  zoom: z.number().finite().min(0.01).max(10),
});
export const SchemaHiddenNodesSchema = z
  .array(z.string().min(1))
  .refine((ids) => ids.length <= 2000, "too many hidden nodes in one layout");
export const SaveSchemaLayoutSchema = z.object({
  workspace: z.string().min(1).max(200),
  engine: EngineSchema,
  scope: z.string().min(1).max(200),
  positions: z
    .record(
      z.object({
        x: z.number().finite(),
        y: z.number().finite(),
      }),
    )
    .refine((p) => Object.keys(p).length <= 2000, "too many nodes in one layout"),
  viewport: SchemaViewportSchema.optional(),
  hiddenNodes: SchemaHiddenNodesSchema.optional(),
});
export const SetBindingSchema = z.object({ workspaceIds: z.array(z.string()) });

// --- Agent policies (validated server-side before storage; spec §9.2, default deny) ---
export const RoleNameSchema = z
  .string()
  .regex(/^[a-zA-Z_][a-zA-Z0-9_]{2,62}$/, "role name must be a valid identifier (3-63 chars)");
export const RoleScriptQuerySchema = z.object({
  workspace: z.string().min(1),
  mode: z.enum(["read", "write"]).default("read"),
  role: RoleNameSchema.default("querydeck_agent_ro"),
  schema: z.string().min(1).default("public"),
});

const MaskingModeSchema = z.enum(["off", "redact", "hash", "partial"]);
const PolicyPresetSchema = z.enum(["read-analytics", "support-lookup", "ops-write", "prod-read", "custom"]);
const PolicyEnvironmentSchema = z.enum(["dev", "staging", "prod"]);

const SqlOperationsSchema = z
  .object({
    read: z.boolean(),
    insert: z.boolean(),
    update: z.boolean(),
    delete: z.boolean(),
    ddl: z.boolean(),
  })
  .strict();
const MongoOperationsSchema = z
  .object({
    find: z.boolean(),
    aggregate: z.boolean(),
    // New v2 read ops default to allowed (they are still policy-gated per scope).
    count: z.boolean().default(true),
    estimatedCount: z.boolean().default(true),
    distinct: z.boolean().default(true),
    describe: z.boolean().default(true),
    insert: z.boolean(),
    update: z.boolean(),
    delete: z.boolean(),
  })
  .strict();
const SqlLimitsSchema = z
  .object({
    maxRows: z.number().int().min(1).max(100_000),
    maxBytes: z.number().int().min(1).max(100_000_000),
    timeoutMs: z.number().int().min(1).max(600_000),
    maxPageSize: z.number().int().min(1).max(10_000).default(500),
  })
  .strict();
const MongoLimitsSchema = z
  .object({
    maxDocs: z.number().int().min(1).max(100_000),
    maxBytes: z.number().int().min(1).max(100_000_000),
    timeoutMs: z.number().int().min(1).max(600_000),
    maxPageSize: z.number().int().min(1).max(10_000).default(500),
  })
  .strict();

// --- Shared controls ---------------------------------------------------------------
const DangerousSchema = z
  .object({
    export: z.boolean(),
    fullScan: z.boolean(),
    crossCollection: z.boolean(),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_DANGEROUS));

const ObjectsSchema = z
  .object({
    databasesAllow: z.array(z.string()),
    schemasAllow: z.array(z.string()),
    tablesAllow: z.array(z.string()),
    tablesDeny: z.array(z.string()),
    systemDeny: z.boolean(),
    viewOnly: z.boolean(),
    systemCollectionsDeny: z.boolean(),
    cappedCollectionsDeny: z.boolean(),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_OBJECTS));

const FieldRuleSchema = z
  .object({
    mode: MaskingModeSchema.optional(),
    allow: z.record(z.array(z.string())).optional(),
    deny: z.record(z.array(z.string())).optional(),
  })
  .strict();

const FieldsSchema = z
  .object({
    secretPatterns: z.array(z.string()),
    mode: MaskingModeSchema,
    allow: z.record(z.array(z.string())),
    deny: z.record(z.array(z.string())),
    perOperation: z.record(FieldRuleSchema),
    forbidSelectStar: z.boolean(),
    forbidEmptyProjection: z.boolean(),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_FIELDS));

const RowsSchema = z
  .object({
    mandatoryFilters: z.array(z.string()),
    defaultFilters: z.array(z.string()),
    maxAgeDays: z.number().int().min(1).max(36_500).nullable(),
    piiClasses: z.record(z.array(z.string())),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_ROWS));

const ResultsSchema = z
  .object({
    requirePagination: z.boolean(),
    autoInjectLimit: z.boolean(),
    truncation: z.enum(["marker", "resume", "deny"]),
    maxEstimatedCost: z.number().int().min(1).max(10_000_000).nullable(),
    maxJsonDepth: z.number().int().min(1).max(256),
    maxBsonBytes: z.number().int().min(1).max(100_000_000),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_RESULTS));

const RateSchema = z
  .object({
    perMinute: z.number().int().min(1).max(100_000),
    perOperation: z.record(z.number().int().min(1).max(100_000)),
    concurrent: z.number().int().min(1).max(32),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_RATE));

const AuditSchema = z
  .object({
    queryText: z.enum(["full", "hash", "redact"]),
    alerts: z
      .object({
        denySpike: z.number().int().min(0).max(10_000),
        prodWrite: z.boolean(),
        largeScan: z.boolean(),
      })
      .strict(),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_AUDIT));

const ViewsSchema = z
  .object({ manage: z.boolean() })
  .strict()
  .default(() => structuredClone(DEFAULT_VIEWS));

const PolicyControlsSchema = z
  .object({
    dangerous: DangerousSchema,
    objects: ObjectsSchema,
    fields: FieldsSchema,
    rows: RowsSchema,
    results: ResultsSchema,
    rate: RateSchema,
    audit: AuditSchema,
    views: ViewsSchema,
  })
  .strict()
  .default(() => structuredClone(DEFAULT_CONTROLS));

// --- SQL controls ------------------------------------------------------------------
const SqlStatementsSchema = z
  .object({
    multi: z.boolean(),
    maxJoins: z.number().int().min(0).max(64),
    joinTypes: z.array(z.enum(["inner", "left", "right", "full", "cross"])),
    maxSubqueries: z.number().int().min(0).max(64),
    maxCteDepth: z.number().int().min(0).max(64),
    recursiveCte: z.boolean(),
    forUpdate: z.boolean(),
    selectInto: z.boolean(),
    explainAnalyze: z.boolean(),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_SQL_CONTROLS.statements));

const SqlPerformanceSchema = z
  .object({
    idleInTransactionMs: z.number().int().min(1).max(600_000),
    maxCost: z.number().int().min(1).max(10_000_000).nullable(),
    seqScanGuard: z.boolean(),
    largeTableRows: z.number().int().min(1).max(1_000_000_000),
    workMemMb: z.number().int().min(1).max(4096),
    parallelWorkers: z.number().int().min(0).max(64),
    searchPath: z.array(z.string()),
    killLongQueries: z.boolean(),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_SQL_CONTROLS.performance));

const SqlWritesSchema = z
  .object({
    structuredOnly: z.boolean(),
    maxAffectedRows: z.number().int().min(1).max(100_000),
    returning: z.enum(["none", "filtered", "all"]),
    upsert: z.boolean(),
    softDeleteField: z.string().min(1).max(128).nullable(),
    truncate: z.boolean(),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_SQL_CONTROLS.writes));

const SqlControlsSchema = z
  .object({
    statements: SqlStatementsSchema,
    ddlAllow: z.array(z.string()),
    performance: SqlPerformanceSchema,
    writes: SqlWritesSchema,
  })
  .strict()
  .default(() => structuredClone(DEFAULT_SQL_CONTROLS));

// --- Mongo controls ----------------------------------------------------------------
const MongoFindSchemaControls = z
  .object({
    emptyFilter: z.enum(["allow", "deny"]),
    maxDepth: z.number().int().min(1).max(256),
    maxFilterKeys: z.number().int().min(1).max(10_000),
    operatorAllow: z.array(z.string()),
    sortAllow: z.array(z.string()),
    requireIndexedEquality: z.boolean(),
    indexRequiredAbove: z.number().int().min(0).max(1_000_000_000),
    requireHint: z.boolean(),
    allowDiskUse: z.boolean(),
    readPreference: z.enum(["primary", "secondary", "secondaryPreferred", "nearest"]),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_MONGO_CONTROLS.find));

const MongoAggregateControlsSchema = z
  .object({
    mode: z.enum(["allowlist", "denylist"]),
    stagesAllow: z.array(z.string()),
    stagesDeny: z.array(z.string()),
    maxStages: z.number().int().min(1).max(500),
    forceTerminalLimit: z.boolean(),
    lookup: z
      .object({
        enabled: z.boolean(),
        maxDepth: z.number().int().min(0).max(16),
        collectionsAllow: z.array(z.string()),
      })
      .strict(),
    facet: z
      .object({
        enabled: z.boolean(),
        maxBranches: z.number().int().min(1).max(100),
      })
      .strict(),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_MONGO_CONTROLS.aggregate));

const MongoCountSchemaControls = z
  .object({ estimated: z.boolean(), distinct: z.boolean() })
  .strict()
  .default(() => structuredClone(DEFAULT_MONGO_CONTROLS.count));

const MongoDescribeSchema = z
  .object({
    sampleSize: z.number().int().min(0).max(1000),
    profile: MaskingModeSchema,
    indexMetadata: z.boolean(),
    stats: z.boolean(),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_MONGO_CONTROLS.describe));

const MongoWritesSchema = z
  .object({
    maxMatched: z.number().int().min(1).max(100_000),
    maxModified: z.number().int().min(1).max(100_000),
    updateOpsAllow: z.array(z.string()),
    replacement: z.boolean(),
    upsert: z.boolean(),
    multi: z.boolean(),
    softDeleteField: z.string().min(1).max(128).nullable(),
    collectionPatterns: z.array(z.string()),
    requiredFields: z.record(z.array(z.string())),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_MONGO_CONTROLS.writes));

const MongoAdminSchema = z
  .object({
    transactions: z.boolean(),
    changeStreams: z.boolean(),
    indexes: z.boolean(),
    gridfs: z.boolean(),
    users: z.boolean(),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_MONGO_CONTROLS.admin));

const MongoControlsSchema = z
  .object({
    find: MongoFindSchemaControls,
    aggregate: MongoAggregateControlsSchema,
    count: MongoCountSchemaControls,
    describe: MongoDescribeSchema,
    writes: MongoWritesSchema,
    admin: MongoAdminSchema,
  })
  .strict()
  .default(() => structuredClone(DEFAULT_MONGO_CONTROLS));

// --- Elevated access ---------------------------------------------------------------
const ElevatedScopeSchema = z
  .object({
    schema: z.string().optional(),
    table: z.string().optional(),
    db: z.string().optional(),
    collection: z.string().optional(),
  })
  .strict();

const ElevatedSchema = z
  .object({
    enabled: z.boolean(),
    ttlSeconds: z.number().int().min(30).max(86_400),
    ops: z.array(z.string()),
    scopes: z.array(ElevatedScopeSchema),
  })
  .strict()
  .default(() => structuredClone(DEFAULT_ELEVATED));

// --- Policies ------------------------------------------------------------------------
const SqlScopeSchema = z
  .object({
    scope: z.enum(["workspace", "schema", "table"]),
    schema: z.string().optional(),
    table: z.string().optional(),
    operations: SqlOperationsSchema,
  })
  .strict()
  .superRefine((s, ctx) => {
    if (s.scope === "schema" && !s.schema) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["schema"], message: "schema scope requires schema" });
    }
    if (s.scope === "table" && !s.table) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["table"], message: "table scope requires table" });
    }
    if (s.scope === "workspace" && (s.schema !== undefined || s.table !== undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scope"],
        message: "workspace scope must not set schema/table",
      });
    }
  });

const MongoScopeSchema = z
  .object({
    scope: z.enum(["workspace", "db", "collection"]),
    db: z.string().optional(),
    collection: z.string().optional(),
    operations: MongoOperationsSchema,
  })
  .strict()
  .superRefine((s, ctx) => {
    if (s.scope === "db" && !s.db) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["db"], message: "db scope requires db" });
    }
    if (s.scope === "collection" && !s.collection) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["collection"],
        message: "collection scope requires collection",
      });
    }
    if (s.scope === "workspace" && (s.db !== undefined || s.collection !== undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scope"],
        message: "workspace scope must not set db/collection",
      });
    }
  });

export const SqlPolicySchema = z
  .object({
    version: z.literal(2).default(2),
    preset: PolicyPresetSchema.default("read-analytics"),
    environment: PolicyEnvironmentSchema.default("dev"),
    operations: SqlOperationsSchema,
    limits: SqlLimitsSchema,
    scopes: z.array(SqlScopeSchema).optional(),
    controls: PolicyControlsSchema,
    sql: SqlControlsSchema,
    elevated: ElevatedSchema,
  })
  .strict();

export const MongoPolicySchema = z
  .object({
    version: z.literal(2).default(2),
    preset: PolicyPresetSchema.default("read-analytics"),
    environment: PolicyEnvironmentSchema.default("dev"),
    operations: MongoOperationsSchema,
    limits: MongoLimitsSchema,
    scopes: z.array(MongoScopeSchema).optional(),
    controls: PolicyControlsSchema,
    mongo: MongoControlsSchema,
    elevated: ElevatedSchema,
  })
  .strict();

// --- v2 elevation grants --------------------------------------------------------------
/** Self-service elevation request: an agent asks for ops the base policy denies. */
export const ElevationRequestSchema = z.object({
  workspaceId: z.string().min(1),
  ops: z.array(z.string().min(1).max(64)).min(1).max(50),
  scopes: z
    .array(
      z
        .object({
          schema: z.string().optional(),
          table: z.string().optional(),
          db: z.string().optional(),
          collection: z.string().optional(),
        })
        .strict(),
    )
    .max(50)
    .optional(),
  reason: z.string().max(1000).optional(),
  ttlSeconds: z.number().int().min(30).max(86_400).optional(),
});

/** Filter for the active-grants list. */
export const GrantListQuerySchema = z.object({
  agentId: z.string().min(1).optional(),
  workspaceId: z.string().min(1).optional(),
});

// --- v2 saved views -----------------------------------------------------------------
export const SavedViewKindSchema = z
  .enum(["sql-table", "sql-query", "mongo-find", "mongo-aggregate"])
  .describe(
    "View kind. Postgres: sql-table (structured table read), sql-query (raw read-only SQL). MongoDB: mongo-find (raw find filter), mongo-aggregate (raw JSON aggregation pipeline).",
  );
export const SavedViewParamSchema = z
  .object({
    name: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, "invalid parameter name"),
    type: z.enum(["string", "number", "boolean"]),
    required: z.boolean().optional(),
    description: z.string().max(500).optional(),
  })
  .strict();
export const SqlViewFilterSchema = z
  .object({
    column: z.string().min(1).max(128),
    op: z.enum(SQL_VIEW_FILTER_OPS),
    value: z.unknown().optional(),
  })
  .strict()
  .describe(
    'One sql-table operator clause. op is one of eq, ne, lt, lte, gt, gte, like, ilike, contains, starts_with, ends_with, in, is_null, is_not_null. value is required except for is_null/is_not_null; for in it must be a non-empty array. A scalar string ":name" references a parameter.',
  );
export const SavedViewDefinitionSchema = z
  .object({
    kind: SavedViewKindSchema,
    schema: z.string().min(1).max(128).optional().describe("sql-table: schema name (required)."),
    table: z.string().min(1).max(128).optional().describe("sql-table: table or view name (required)."),
    columns: z
      .array(z.string().min(1).max(128))
      .max(500)
      .optional()
      .describe("sql-table: columns to select; omit for *."),
    where: z
      .record(z.unknown())
      .optional()
      .describe("sql-table: equality clauses { column: value } joined with AND. Use filters for operators."),
    filters: z
      .array(SqlViewFilterSchema)
      .max(50)
      .optional()
      .describe(
        'sql-table: operator clauses [{ column, op, value }] joined with AND, e.g. { column: "name", op: "contains", value: ":term" }.',
      ),
    orderBy: z
      .object({ column: z.string().min(1).max(128), dir: z.enum(["asc", "desc"]).optional() })
      .strict()
      .nullable()
      .optional()
      .describe('sql-table: { column, dir?: "asc" | "desc" }.'),
    sql: z
      .string()
      .min(1)
      .max(100_000)
      .optional()
      .describe(
        "sql-query: one read-only SQL statement. Bind parameters positionally as $1, $2, ...; params[0] binds $1, params[1] binds $2, ...",
      ),
    db: z.string().min(1).max(128).optional().describe("Mongo: database name (required)."),
    collection: z.string().min(1).max(128).optional().describe("Mongo: collection name (required)."),
    filter: z
      .record(z.unknown())
      .optional()
      .describe("mongo-find: raw MongoDB filter document; placeholders resolve anywhere inside it."),
    projection: z.record(z.unknown()).optional().describe("mongo-find: projection document (not templated)."),
    sort: z
      .record(z.union([z.literal(1), z.literal(-1)]))
      .optional()
      .describe("mongo-find: sort document."),
    pipeline: z
      .array(z.record(z.unknown()))
      .max(200)
      .optional()
      .describe("mongo-aggregate: raw JSON aggregation pipeline (required, non-empty); placeholders resolve anywhere."),
    limit: z.number().int().min(1).max(10_000).optional().describe("Row/document cap, 1-10000."),
  })
  .strict();
export const CreateSavedViewSchema = z.object({
  workspaceId: z.string().min(1),
  name: z.string().min(1).max(100),
  description: z.string().max(1000).optional(),
  definition: SavedViewDefinitionSchema,
  params: z.array(SavedViewParamSchema).max(50).optional(),
  sharedAgentIds: z.array(z.string().min(1)).max(200).optional(),
});
export const UpdateSavedViewSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(1000).nullable().optional(),
  definition: SavedViewDefinitionSchema.optional(),
  params: z.array(SavedViewParamSchema).max(50).optional(),
  sharedAgentIds: z.array(z.string().min(1)).max(200).optional(),
});
export const RunSavedViewSchema = z.object({ params: z.record(z.unknown()).optional() });

// --- v2 simulator / resume ----------------------------------------------------------
export const SimulationSchema = z.object({
  agentId: z.string().min(1),
  workspaceId: z.string().min(1),
  kind: z.enum(["sql", "mongo-find", "mongo-aggregate"]),
  sql: z.string().min(1).max(100_000).optional(),
  db: z.string().min(1).optional(),
  collection: z.string().min(1).optional(),
  filter: z.record(z.unknown()).optional(),
  pipeline: z.array(z.record(z.unknown())).min(1).max(200).optional(),
});
export const SqlResumeSchema = z.object({
  workspace: z.string().min(1),
  queryId: z.string().min(1).max(200),
  offset: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(10_000).optional(),
});
export const MongoResumeSchema = MongoFindSchema.extend({
  skip: z.number().int().min(0),
});
export const MongoDistinctSchema = z.object({
  workspace: z.string().min(1),
  db: z.string().min(1),
  collection: z.string().min(1),
  field: z.string().min(1).max(256),
  filter: z.record(z.unknown()).optional(),
});
export const PolicyVersionQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) });

// --- In-app help content -------------------------------------------------------------
// The help page manifest: sections -> topics, each topic pointing at one Markdown file.
export const HelpTopicSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "topic id must be kebab-case"),
    title: z.string().min(1),
    description: z.string().optional(),
    file: z.string().min(1),
    keywords: z.array(z.string().min(1)).optional(),
    order: z.number().int().optional(),
  })
  .strict();

export const HelpSectionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "section id must be kebab-case"),
    title: z.string().min(1),
    description: z.string().optional(),
    order: z.number().int().optional(),
    topics: z.array(HelpTopicSchema).min(1),
  })
  .strict();

export const HelpManifestSchema = z
  .object({
    version: z.literal(1),
    sections: z.array(HelpSectionSchema).min(1),
  })
  .strict()
  .superRefine((manifest, ctx) => {
    const sectionIds = new Set<string>();
    for (const section of manifest.sections) {
      if (sectionIds.has(section.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `duplicate section id "${section.id}"` });
      }
      sectionIds.add(section.id);
      const topicIds = new Set<string>();
      for (const topic of section.topics) {
        if (topicIds.has(topic.id)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `duplicate topic id "${topic.id}" in section "${section.id}"`,
          });
        }
        topicIds.add(topic.id);
      }
    }
  });
