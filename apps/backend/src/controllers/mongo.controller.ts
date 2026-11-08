// Mongo controllers (spec §8, §12.1). Separate from SQL — no forced-uniform layer.
import type { Context } from "hono";
import { openDb } from "@dbhub/core";
import {
  listDatabases, listCollections, describeCollection, findDocs, countDocs, aggregateDocs, writeDocs,
} from "@dbhub/mongo";
import { needEngine } from "../ctx.js";
import { z } from "zod";

const db = openDb();

export async function listDatabasesHandler(c: Context) {
  const ctx = needEngine(c.req.query("workspace"), c, "mongodb");
  if (!ctx) return;
  return c.json(await listDatabases(ctx.w.id, ctx.uri));
}

export async function listCollectionsHandler(c: Context) {
  const ctx = needEngine(c.req.query("workspace"), c, "mongodb");
  if (!ctx) return;
  const dbName = c.req.query("db");
  if (!dbName) return c.json({ error: "missing db" }, 400);
  return c.json(await listCollections(ctx.w.id, ctx.uri, dbName));
}

export async function describeCollectionHandler(c: Context) {
  const ctx = needEngine(c.req.query("workspace"), c, "mongodb");
  if (!ctx) return;
  const dbName = c.req.query("db"), collection = c.req.query("collection");
  if (!dbName || !collection) return c.json({ error: "missing db/collection" }, 400);
  return c.json(await describeCollection(ctx.w.id, ctx.uri, dbName, collection));
}

const findSchema = z.object({
  db: z.string().min(1),
  collection: z.string().min(1),
  filter: z.record(z.unknown()).default({}),
  projection: z.record(z.unknown()).optional(),
  sort: z.record(z.union([z.literal(1), z.literal(-1)])).optional(),
  limit: z.number().int().min(1).max(1000).optional(),
  skip: z.number().int().min(0).optional(),
});

export async function findDocsHandler(c: Context) {
  const body = await c.req.json().catch(() => null);
  if (!body?.workspace) return c.json({ error: "missing workspace" }, 400);
  const ctx = needEngine(body.workspace, c, "mongodb");
  if (!ctx) return;
  const parsed = findSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);
  try {
    return c.json(await findDocs(db, { workspaceId: ctx.w.id, uri: ctx.uri, req: parsed.data, actorType: "human", actorId: "local" }));
  } catch (e: any) {
    return c.json({ error: e.message, code: e.code ?? "MONGO_QUERY_FAILED" }, e.code === "MONGO_FILTER_BLOCKED" ? 400 : 500);
  }
}

export async function countDocsHandler(c: Context) {
  const body = await c.req.json().catch(() => null);
  const ctx = needEngine(body?.workspace, c, "mongodb");
  if (!ctx) return;
  const parsed = z.object({ db: z.string(), collection: z.string(), filter: z.record(z.unknown()).default({}) }).safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);
  try {
    return c.json(await countDocs(db, { workspaceId: ctx.w.id, uri: ctx.uri, req: parsed.data, actorType: "human", actorId: "local" }));
  } catch (e: any) { return c.json({ error: e.message, code: e.code }, 400); }
}

export async function aggregateDocsHandler(c: Context) {
  const body = await c.req.json().catch(() => null);
  const ctx = needEngine(body?.workspace, c, "mongodb");
  if (!ctx) return;
  const parsed = z.object({ db: z.string(), collection: z.string(), pipeline: z.array(z.record(z.unknown())).min(1) }).safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);
  try {
    return c.json(await aggregateDocs(db, { workspaceId: ctx.w.id, uri: ctx.uri, req: parsed.data, actorType: "human", actorId: "local" }));
  } catch (e: any) {
    return c.json({ error: e.message, code: e.code ?? "MONGO_AGG_FAILED" }, e.code === "MONGO_PIPELINE_BLOCKED" ? 400 : 500);
  }
}

export async function writeDocsHandler(c: Context) {
  const body = await c.req.json().catch(() => null);
  const ctx = needEngine(body?.workspace, c, "mongodb");
  if (!ctx) return;
  const parsed = z.object({
    op: z.enum(["insert", "update", "delete"]),
    db: z.string(), collection: z.string(),
    filter: z.record(z.unknown()).default({}),
    document: z.unknown().optional(),
    update: z.unknown().optional(),
  }).safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);
  try {
    return c.json(await writeDocs(db, { workspaceId: ctx.w.id, uri: ctx.uri, actorType: "human", actorId: "local", op: parsed.data.op, req: parsed.data }));
  } catch (e: any) {
    const status = e.code === "AGENT_WRITE_BLOCKED" ? 403 : e.code === "BROAD_FILTER" || e.code === "MONGO_FILTER_BLOCKED" ? 400 : 500;
    return c.json({ error: e.message, code: e.code ?? "MONGO_WRITE_FAILED" }, status);
  }
}
