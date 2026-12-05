// Mongo controllers (spec §8, §12.1). THIN over @querydeck/mongo services — separate from
// SQL (no forced-uniform layer), same pipeline guarantees. All validation uses the
// shared schemas from @querydeck/types/zod (no inline re-declarations).
import type { Context } from "hono";
import { HUMAN_ACTOR, openDb, parseConnectionUri, resolveWorkspaceForEngine } from "@querydeck/core";
import {
  listDatabases,
  listCollections,
  describeCollection,
  findDocs,
  countDocs,
  aggregateDocs,
  writeDocs,
  exportDocs,
  generateMongoReadOnlyUser,
  generateMongoWriteUser,
  describeSchemaGraph,
} from "@querydeck/mongo";
import {
  MongoFindSchema,
  MongoCountSchema,
  MongoAggregateSchema,
  MongoWriteSchema,
  MongoExportQuerySchema,
  WorkspaceQuerySchema,
  MongoDbQuerySchema,
  MongoCollectionQuerySchema,
  RoleScriptQuerySchema,
  MongoSchemaGraphQuerySchema,
} from "@querydeck/types/zod";
import { parseBody, parseQuery } from "../http.js";

const db = openDb();

export async function listDatabasesHandler(c: Context) {
  const { workspace } = parseQuery(c, WorkspaceQuerySchema);
  return c.json(await listDatabases(db, HUMAN_ACTOR, workspace));
}

export async function listCollectionsHandler(c: Context) {
  const { workspace, db: dbName } = parseQuery(c, MongoDbQuerySchema);
  return c.json(await listCollections(db, HUMAN_ACTOR, workspace, dbName));
}

export async function describeCollectionHandler(c: Context) {
  const { workspace, db: dbName, collection } = parseQuery(c, MongoCollectionQuerySchema);
  return c.json(await describeCollection(db, HUMAN_ACTOR, workspace, dbName, collection));
}

export async function findDocsHandler(c: Context) {
  const body = await parseBody(c, MongoFindSchema);
  return c.json(await findDocs(db, HUMAN_ACTOR, body.workspace, body));
}

export async function countDocsHandler(c: Context) {
  const body = await parseBody(c, MongoCountSchema);
  return c.json(await countDocs(db, HUMAN_ACTOR, body.workspace, body));
}

export async function aggregateDocsHandler(c: Context) {
  const body = await parseBody(c, MongoAggregateSchema);
  return c.json(await aggregateDocs(db, HUMAN_ACTOR, body.workspace, body));
}

export async function writeDocsHandler(c: Context) {
  const body = await parseBody(c, MongoWriteSchema);
  return c.json(await writeDocs(db, HUMAN_ACTOR, body.workspace, body.op, body));
}

export async function exportDocsHandler(c: Context) {
  const q = parseQuery(c, MongoExportQuerySchema);
  const payload = await exportDocs(db, HUMAN_ACTOR, q.workspace, q);
  c.header("Content-Type", payload.contentType);
  c.header("Content-Disposition", `attachment; filename="${payload.filename}"`);
  if (payload.truncated) c.header("X-QueryDeck-Truncated", "true");
  return c.body(payload.body);
}

// Database-native enforcement helper (spec §10): restricted-user script for mongosh.
export async function schemaGraphHandler(c: Context) {
  const { workspace, db: dbName } = parseQuery(c, MongoSchemaGraphQuerySchema);
  return c.json(await describeSchemaGraph(db, HUMAN_ACTOR, workspace, dbName));
}

export async function roleScriptHandler(c: Context) {
  const q = parseQuery(c, RoleScriptQuerySchema);
  const { uri } = resolveWorkspaceForEngine(db, q.workspace, "mongodb");
  const dbName = parseConnectionUri(uri).database || "admin";
  const script =
    q.mode === "write" ? generateMongoWriteUser(q.role, dbName) : generateMongoReadOnlyUser(q.role, dbName);
  return c.json({ script });
}
