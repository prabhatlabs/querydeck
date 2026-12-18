// Mongo controllers (spec §8, §12.1). THIN over @querydeck/mongo services — separate from
// SQL (no forced-uniform layer), same pipeline guarantees. All validation uses the
// shared schemas from @querydeck/types/zod (no inline re-declarations).
import type { Context } from "hono";
import { HUMAN_ACTOR, openDb } from "@querydeck/core";
import {
  listDatabases,
  listCollections,
  describeCollection,
  findDocs,
  countDocs,
  aggregateDocs,
  distinctDocs,
  writeDocs,
  createCollection,
  dropCollection,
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
  MongoCreateCollectionSchema,
  MongoDropCollectionSchema,
  MongoExportQuerySchema,
  WorkspaceQuerySchema,
  MongoDbQuerySchema,
  MongoCollectionQuerySchema,
  MongoSchemaGraphQuerySchema,
  MongoDistinctSchema,
} from "@querydeck/types/zod";
import { parseBody, parseQuery, sendExport } from "../http.js";
import { roleScriptResponse } from "./role-script.js";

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

export async function distinctHandler(c: Context) {
  const body = await parseBody(c, MongoDistinctSchema);
  return c.json(await distinctDocs(db, HUMAN_ACTOR, body.workspace, body));
}

export async function writeDocsHandler(c: Context) {
  const body = await parseBody(c, MongoWriteSchema);
  return c.json(await writeDocs(db, HUMAN_ACTOR, body.workspace, body.op, body));
}

export async function createCollectionHandler(c: Context) {
  const body = await parseBody(c, MongoCreateCollectionSchema);
  return c.json(await createCollection(db, HUMAN_ACTOR, body.workspace, { db: body.db, collection: body.collection }));
}

export async function dropCollectionHandler(c: Context) {
  const body = await parseBody(c, MongoDropCollectionSchema);
  return c.json(await dropCollection(db, HUMAN_ACTOR, body.workspace, { db: body.db, collection: body.collection }));
}

export async function exportDocsHandler(c: Context) {
  const q = parseQuery(c, MongoExportQuerySchema);
  return sendExport(c, await exportDocs(db, HUMAN_ACTOR, q.workspace, q));
}

// Database-native enforcement helper (spec §10): restricted-user script for mongosh.
export async function schemaGraphHandler(c: Context) {
  const { workspace, db: dbName } = parseQuery(c, MongoSchemaGraphQuerySchema);
  return c.json(await describeSchemaGraph(db, HUMAN_ACTOR, workspace, dbName));
}

export async function roleScriptHandler(c: Context) {
  return roleScriptResponse(c, db, "mongodb", "admin", ({ mode, role, dbName }) =>
    mode === "write" ? generateMongoWriteUser(role, dbName) : generateMongoReadOnlyUser(role, dbName),
  );
}
