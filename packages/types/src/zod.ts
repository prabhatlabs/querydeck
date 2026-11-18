import { z } from "zod";

export const EngineSchema = z.enum(["postgres", "mongodb"]);
export const SslModeSchema = z.enum(["disable", "prefer", "require"]);
export const ViewModeSchema = z.enum(["grid", "list"]);
export const SortDirSchema = z.enum(["asc", "desc"]);
export const ExportFormatSchema = z.enum(["csv", "json"]);
export const MongoWriteOpSchema = z.enum(["insert", "update", "delete"]);
export const MongoSortDirSchema = z.union([z.literal(1), z.literal(-1)]);

export const CreateWorkspaceSchema = z.object({
  name: z.string().min(1).max(100),
  engine: EngineSchema,
  connectionUri: z.string().trim().url().optional(),
  ssl: SslModeSchema.optional(),
});
export const UpdateWorkspaceSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  connectionUri: z.string().trim().url().optional(),
  ssl: SslModeSchema.optional(),
});
export const CreateAgentSchema = z.object({ name: z.string().min(1).max(64), workspaceIds: z.array(z.string()).default([]) });
export const LoginSchema = z.object({ password: z.string().min(1) });
export const ChangePasswordSchema = z.object({ currentPassword: z.string(), newPassword: z.string().min(8) });
export const SqlQuerySchema = z.object({ workspace: z.string(), sql: z.string().min(1).max(100_000), explain: z.boolean().optional() });
export const MongoFindSchema = z.object({
  workspace: z.string().min(1),
  db: z.string().min(1), collection: z.string().min(1),
  filter: z.record(z.unknown()).default({}),
  projection: z.record(z.unknown()).optional(),
  sort: z.record(MongoSortDirSchema).optional(),
  limit: z.number().int().min(1).max(1000).optional(),
  skip: z.number().int().min(0).optional(),
});
export const MongoCountSchema = z.object({
  workspace: z.string().min(1),
  db: z.string().min(1), collection: z.string().min(1),
  filter: z.record(z.unknown()).default({}),
});
export const MongoAggregateSchema = z.object({
  workspace: z.string().min(1),
  db: z.string().min(1), collection: z.string().min(1),
  pipeline: z.array(z.record(z.unknown())).min(1),
});
export const MongoWriteSchema = z.object({
  workspace: z.string().min(1),
  op: MongoWriteOpSchema,
  db: z.string().min(1), collection: z.string().min(1),
  filter: z.record(z.unknown()).optional(),
  document: z.unknown().optional(),
  update: z.unknown().optional(),
});
export const TestWorkspaceSchema = z.object({
  connectionUri: z.string().trim().url().optional(),
  ssl: SslModeSchema.optional(),
});
export const RotateEncryptionSchema = z.object({ passphrase: z.string().min(8).max(256) });
export const DataQuerySchema = z.object({
  workspace: z.string().min(1),
  schema: z.string().min(1),
  table: z.string().min(1),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(500).default(100),
  sortBy: z.string().optional(),
  sortDir: SortDirSchema.default("asc"),
  filterCol: z.string().optional(),
  filterVal: z.string().optional(),
});
