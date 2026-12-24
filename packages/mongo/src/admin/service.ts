// Mongo admin operations through the shared pipeline: policy gate (object scope +
// explicit admin switches for agents), query log entry, and a single engine call.
import { QueryDeckError, resolveMongoGuard, resolveWorkspaceForEngine, withQueryLog, type Db } from "@querydeck/core";
import type {
  Actor,
  MongoCreateIndexInput,
  MongoDropDatabaseInput,
  MongoDropIndexInput,
  MongoRenameCollectionInput,
  WriteResult,
} from "@querydeck/types";
import { getClientForWorkspace } from "../connection/pool.js";
import { validateCollectionName } from "../collections/service.js";
import { assertMongoCollectionAccess } from "../query/access.js";

function validateDbName(name: string): void {
  if (!name || name.includes("\0") || name === "admin" || name === "local" || name === "config") {
    throw new QueryDeckError(`invalid or protected database name: ${JSON.stringify(name)}`, "INVALID_IDENTIFIER", 400);
  }
}

function assertAgentAdmin(actor: Actor, allowed: boolean, op: string): void {
  if (actor.type === "agent" && !allowed) {
    throw QueryDeckError.blocked(`${op} is disabled by agent policy (admin.${op})`, "ADMIN_DENIED", 403);
  }
}

export async function createIndex(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: MongoCreateIndexInput,
): Promise<WriteResult> {
  validateCollectionName(req.collection);
  if (!req.db || req.db.includes("\0")) {
    throw new QueryDeckError(`invalid database name: ${JSON.stringify(req.db)}`, "INVALID_IDENTIFIER", 400);
  }
  if (req.keys.length === 0) throw new QueryDeckError("at least one index key is required", "INVALID_WRITE", 400);
  const target = `${req.db}.${req.collection}`;
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `mongo:create_index ${target}`, target },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [
        { op: "find", db: req.db, collection: req.collection },
      ]);
      assertAgentAdmin(actor, guard.policy.mongo.admin.indexes, "indexes");
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      if (actor.type === "agent") {
        await assertMongoCollectionAccess(client, req.db, req.collection, guard.policy);
      }
      const key = Object.fromEntries(req.keys.map((k) => [k.field, k.direction]));
      const started = Date.now();
      const name = await client
        .db(req.db)
        .collection(req.collection)
        .createIndex(key, { unique: req.unique === true, ...(req.name ? { name: req.name } : {}) });
      const duration_ms = Date.now() - started;
      return { duration_ms, summary: `created index ${name} on ${target}`, result: { ok: true, name } };
    },
    (res) => res.summary,
  );
}

export async function dropIndex(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: MongoDropIndexInput,
): Promise<WriteResult> {
  validateCollectionName(req.collection);
  if (!req.db || req.db.includes("\0")) {
    throw new QueryDeckError(`invalid database name: ${JSON.stringify(req.db)}`, "INVALID_IDENTIFIER", 400);
  }
  const target = `${req.db}.${req.collection}`;
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `mongo:drop_index ${target}.${req.name}`, target },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [
        { op: "find", db: req.db, collection: req.collection },
      ]);
      assertAgentAdmin(actor, guard.policy.mongo.admin.indexes, "indexes");
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      if (actor.type === "agent") {
        await assertMongoCollectionAccess(client, req.db, req.collection, guard.policy);
      }
      const started = Date.now();
      await client.db(req.db).collection(req.collection).dropIndex(req.name);
      const duration_ms = Date.now() - started;
      return { duration_ms, summary: `dropped index ${req.name} on ${target}`, result: { ok: true } };
    },
    (res) => res.summary,
  );
}

export async function dropDatabase(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: MongoDropDatabaseInput,
): Promise<WriteResult> {
  validateDbName(req.db);
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `mongo:drop_database ${req.db}`, target: req.db },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [{ op: "find", db: req.db }]);
      assertAgentAdmin(actor, guard.policy.mongo.admin.dropDatabase, "dropDatabase");
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      if (actor.type === "agent") {
        if (guard.policy.controls.objects.viewOnly) {
          throw QueryDeckError.blocked(
            `database "${req.db}" cannot be dropped — this policy is view-only`,
            "VIEW_ONLY_DENIED",
            403,
          );
        }
        if (guard.policy.controls.objects.cappedCollectionsDeny) {
          const cols = (await client.db(req.db).listCollections({ "options.capped": true }, { nameOnly: true }).toArray()) as unknown[];
          if (cols.length > 0) {
            throw QueryDeckError.blocked(
              `database "${req.db}" contains protected capped collections`,
              "MONGO_CAPPED_COLLECTION",
              403,
            );
          }
        }
      }
      const started = Date.now();
      await client.db(req.db).dropDatabase();
      const duration_ms = Date.now() - started;
      return { duration_ms, summary: `dropped database ${req.db}`, result: { ok: true } };
    },
    (res) => res.summary,
  );
}

export async function renameCollection(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: MongoRenameCollectionInput,
): Promise<WriteResult> {
  validateCollectionName(req.collection);
  validateCollectionName(req.newName);
  if (req.collection === req.newName) {
    throw new QueryDeckError("new collection name must differ from the current name", "INVALID_WRITE", 400);
  }
  if (!req.db || req.db.includes("\0")) {
    throw new QueryDeckError(`invalid database name: ${JSON.stringify(req.db)}`, "INVALID_IDENTIFIER", 400);
  }
  const target = `${req.db}.${req.collection}`;
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `mongo:rename_collection ${target} -> ${req.newName}`, target },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [
        { op: "find", db: req.db, collection: req.collection },
        { op: "find", db: req.db, collection: req.newName },
      ]);
      assertAgentAdmin(actor, guard.policy.mongo.admin.renameCollection, "renameCollection");
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      if (actor.type === "agent") {
        await assertMongoCollectionAccess(client, req.db, req.collection, guard.policy);
        await assertMongoCollectionAccess(client, req.db, req.newName, guard.policy);
      }
      const started = Date.now();
      await client.db(req.db).renameCollection(req.collection, req.newName);
      const duration_ms = Date.now() - started;
      return {
        duration_ms,
        summary: `renamed collection ${target} to ${req.newName}`,
        result: { ok: true },
      };
    },
    (res) => res.summary,
  );
}
