// Mongo controllers (spec §8, §12.1). Separate from SQL — no forced-uniform layer.
import type { Context } from "hono";
import { openDb, LIMITS } from "@dbhub/core";
import {
  listDatabases, listCollections, describeCollection, findDocs, countDocs, aggregateDocs, writeDocs, docColumns, docsToCsv,
} from "@dbhub/mongo";
import { needEngine } from "../ctx.js";
import { z } from "zod";
import { MongoFindSchema as findSchema, MongoAggregateSchema } from "@dbhub/types/zod";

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

export async function exportDocsHandler(c: Context) {
  const ctx = needEngine(c.req.query("workspace"), c, "mongodb");
  if (!ctx) return;
  const dbName = c.req.query("db"), collection = c.req.query("collection");
  const format = c.req.query("format") === "json" ? "json" : "csv";
  if (!dbName || !collection) return c.json({ error: "missing db/collection" }, 400);
  try {
    // Reuse the find pipeline (validation, caps, logging); exports the collection unfiltered.
    const res = await findDocs(db, { workspaceId: ctx.w.id, uri: ctx.uri, req: { db: dbName, collection, filter: {}, limit: LIMITS.MAX_PAGE_SIZE }, actorType: "human", actorId: "local" });
    if (format === "json") {
      c.header("Content-Type", "application/json");
      c.header("Content-Disposition", `attachment; filename="${collection}.json"`);
      return c.body(JSON.stringify(res.documents, null, 2));
    }
    c.header("Content-Type", "text/csv");
    c.header("Content-Disposition", `attachment; filename="${collection}.csv"`);
    return c.body(docsToCsv(docColumns(res.documents), res.documents));
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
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
  const parsed = MongoAggregateSchema.safeParse(body);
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
