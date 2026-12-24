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
  importCollectionDocs,
  generateMongoReadOnlyUser,
  generateMongoWriteUser,
  describeSchemaGraph,
  cancelMongoQuery,
  createIndex,
  dropIndex,
  dropDatabase,
  renameCollection,
  explainDocs,
  listMongoHistory,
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
  CancelQuerySchema,
  MongoCreateIndexSchema,
  MongoDropIndexSchema,
  MongoDropDatabaseSchema,
  MongoRenameCollectionSchema,
  MongoExplainSchema,
  MongoHistoryQuerySchema,
  MongoImportQuerySchema,
} from "@querydeck/types/zod";
import { parseBody, parseQuery, parseTextBody, sendExport } from "../http.js";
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
  return c.json(await findDocs(db, HUMAN_ACTOR, body.workspace, body, body.requestId));
}

export async function countDocsHandler(c: Context) {
  const body = await parseBody(c, MongoCountSchema);
  return c.json(await countDocs(db, HUMAN_ACTOR, body.workspace, body, body.requestId));
}

export async function aggregateDocsHandler(c: Context) {
  const body = await parseBody(c, MongoAggregateSchema);
  return c.json(await aggregateDocs(db, HUMAN_ACTOR, body.workspace, body, body.requestId));
}

// Best-effort cancel of an in-flight operation started with the same requestId.
export async function cancelQueryHandler(c: Context) {
  const body = await parseBody(c, CancelQuerySchema);
  return c.json({ canceled: cancelMongoQuery(body.requestId) });
}

export async function distinctHandler(c: Context) {
  const body = await parseBody(c, MongoDistinctSchema);
  return c.json(await distinctDocs(db, HUMAN_ACTOR, body.workspace, body, body.requestId));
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

export async function createIndexHandler(c: Context) {
  const body = await parseBody(c, MongoCreateIndexSchema);
  return c.json(
    await createIndex(db, HUMAN_ACTOR, body.workspace, {
      db: body.db,
      collection: body.collection,
      name: body.name,
      keys: body.keys,
      unique: body.unique,
    }),
  );
}

export async function dropIndexHandler(c: Context) {
  const body = await parseBody(c, MongoDropIndexSchema);
  return c.json(
    await dropIndex(db, HUMAN_ACTOR, body.workspace, {
      db: body.db,
      collection: body.collection,
      name: body.name,
    }),
  );
}

export async function dropDatabaseHandler(c: Context) {
  const body = await parseBody(c, MongoDropDatabaseSchema);
  return c.json(await dropDatabase(db, HUMAN_ACTOR, body.workspace, { db: body.db }));
}

export async function renameCollectionHandler(c: Context) {
  const body = await parseBody(c, MongoRenameCollectionSchema);
  return c.json(
    await renameCollection(db, HUMAN_ACTOR, body.workspace, {
      db: body.db,
      collection: body.collection,
      newName: body.newName,
    }),
  );
}

export async function explainDocsHandler(c: Context) {
  const body = await parseBody(c, MongoExplainSchema);
  return c.json(
    await explainDocs(db, HUMAN_ACTOR, body.workspace, {
      db: body.db,
      collection: body.collection,
      mode: body.mode,
      filter: body.filter,
      projection: body.projection,
      sort: body.sort,
      pipeline: body.pipeline,
      requestId: body.requestId,
    }, body.requestId),
  );
}

export async function exportDocsHandler(c: Context) {
  const q = parseQuery(c, MongoExportQuerySchema);
  return sendExport(c, await exportDocs(db, HUMAN_ACTOR, q.workspace, q));
}

// Bulk CSV/JSON/NDJSON import (human-only). Options in query string; raw body text.
export async function importDocsHandler(c: Context) {
  const q = parseQuery(c, MongoImportQuerySchema);
  const data = await parseTextBody(c);
  return c.json(
    await importCollectionDocs(db, HUMAN_ACTOR, q.workspace, {
      db: q.db,
      collection: q.collection,
      format: q.format,
      conflict: q.conflict,
      columns: q.columns,
      header: q.header,
      emptyAsNull: q.emptyAsNull,
      inferTypes: q.inferTypes,
      data,
    }),
  );
}

export async function historyHandler(c: Context) {
  const q = parseQuery(c, MongoHistoryQuerySchema);
  return c.json(listMongoHistory(db, q.workspace, q.limit));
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
