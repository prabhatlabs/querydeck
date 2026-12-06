import { z } from "zod";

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
export const ViewModeSchema = z.enum(["grid", "list"]);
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
  connectionUri: ConnectionUriSchema.optional(),
  ssl: SslModeSchema.optional(),
});
export const UpdateWorkspaceSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  connectionUri: ConnectionUriSchema.optional(),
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
export const SqlWriteSchema = z.object({
  workspace: z.string().min(1),
  op: SqlWriteOpSchema,
  schema: z.string().min(1),
  table: z.string().min(1),
  record: z.record(z.unknown()).optional(),
  set: z.record(z.unknown()).optional(),
  where: z.record(z.unknown()).optional(),
});

export const SqlAddColumnSchema = z.object({
  workspace: z.string().min(1),
  schema: z.string().min(1),
  table: z.string().min(1),
  column: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, "invalid column name"),
  dataType: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z_][a-zA-Z0-9_ ]*(\([0-9, ]*\))?$/, "invalid data type"),
  nullable: z.boolean().optional(),
  defaultValue: z.string().nullable().optional(),
});

export const SqlRenameColumnSchema = z.object({
  workspace: z.string().min(1),
  schema: z.string().min(1),
  table: z.string().min(1),
  from: z.string().min(1),
  to: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, "invalid column name"),
});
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

const SqlOperationsSchema = z.object({
  read: z.boolean(),
  insert: z.boolean(),
  update: z.boolean(),
  delete: z.boolean(),
  ddl: z.boolean(),
});
const MongoOperationsSchema = z.object({
  find: z.boolean(),
  aggregate: z.boolean(),
  insert: z.boolean(),
  update: z.boolean(),
  delete: z.boolean(),
});
const SqlLimitsSchema = z.object({
  maxRows: z.number().int().min(1).max(100_000),
  maxBytes: z.number().int().min(1).max(100_000_000),
  timeoutMs: z.number().int().min(1).max(600_000),
});
const MongoLimitsSchema = z.object({
  maxDocs: z.number().int().min(1).max(100_000),
  maxBytes: z.number().int().min(1).max(100_000_000),
  timeoutMs: z.number().int().min(1).max(600_000),
});
export const SqlPolicySchema = z.object({
  operations: SqlOperationsSchema,
  limits: SqlLimitsSchema,
  scopes: z
    .array(
      z.object({
        scope: z.enum(["workspace", "schema", "table"]),
        schema: z.string().optional(),
        table: z.string().optional(),
        operations: SqlOperationsSchema,
      }),
    )
    .superRefine((scopes, ctx) => {
      scopes.forEach((s, i) => {
        if (s.scope === "schema" && !s.schema) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i, "schema"], message: "schema scope requires schema" });
        }
        if (s.scope === "table") {
          if (!s.table) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i, "table"], message: "table scope requires table" });
          }
        }
        if (s.scope === "workspace" && (s.schema !== undefined || s.table !== undefined)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [i, "scope"],
            message: "workspace scope must not set schema/table",
          });
        }
      });
    })
    .optional(),
});
export const MongoPolicySchema = z.object({
  operations: MongoOperationsSchema,
  limits: MongoLimitsSchema,
  scopes: z
    .array(
      z.object({
        scope: z.enum(["workspace", "db", "collection"]),
        db: z.string().optional(),
        collection: z.string().optional(),
        operations: MongoOperationsSchema,
      }),
    )
    .superRefine((scopes, ctx) => {
      scopes.forEach((s, i) => {
        if (s.scope === "db" && !s.db) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i, "db"], message: "db scope requires db" });
        }
        if (s.scope === "collection" && !s.collection) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [i, "collection"],
            message: "collection scope requires collection",
          });
        }
        if (s.scope === "workspace" && (s.db !== undefined || s.collection !== undefined)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [i, "scope"],
            message: "workspace scope must not set db/collection",
          });
        }
      });
    })
    .optional(),
});
