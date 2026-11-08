import { z } from "zod";

export const EngineSchema = z.enum(["postgres", "mongodb"]);
export const CreateWorkspaceSchema = z.object({
  name: z.string().min(1).max(100),
  engine: EngineSchema,
  connectionUri: z.string().url().optional(),
  ssl: z.enum(["disable", "prefer", "require"]).optional(),
});
export const CreateAgentSchema = z.object({ name: z.string().min(1).max(64), workspaceIds: z.array(z.string()).default([]) });
export const LoginSchema = z.object({ password: z.string().min(1) });
export const ChangePasswordSchema = z.object({ currentPassword: z.string(), newPassword: z.string().min(8) });
export const SqlQuerySchema = z.object({ workspace: z.string(), sql: z.string().min(1).max(100_000), explain: z.boolean().optional() });
export const MongoFindSchema = z.object({
  db: z.string().min(1), collection: z.string().min(1),
  filter: z.record(z.unknown()).default({}),
  projection: z.record(z.unknown()).optional(),
  sort: z.record(z.union([z.literal(1), z.literal(-1)])).optional(),
  limit: z.number().int().min(1).max(1000).optional(),
  skip: z.number().int().min(0).optional(),
});
export const MongoAggregateSchema = z.object({ db: z.string(), collection: z.string(), pipeline: z.array(z.record(z.unknown())).min(1) });
