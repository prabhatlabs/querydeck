// Mongo collection creation through the shared pipeline: policy gate, object and
// collection-pattern checks for agents, query log entry, and a single engine call.
import { QueryDeckError, resolveMongoGuard, resolveWorkspaceForEngine, withQueryLog, type Db } from "@querydeck/core";
import type { Actor, CreateCollectionInput, DropCollectionInput, WriteResult } from "@querydeck/types";
import { getClientForWorkspace } from "../connection/pool.js";
import { assertMongoCollectionAccess } from "../query/access.js";
import { assertCollectionWritable } from "../validation/pipeline.js";

export function validateCollectionName(name: string): void {
  if (!name || name.includes("\0") || name.includes("$") || name.startsWith("system.")) {
    throw new QueryDeckError(`invalid collection name: ${JSON.stringify(name)}`, "INVALID_IDENTIFIER", 400);
  }
}

export async function createCollection(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: CreateCollectionInput,
): Promise<WriteResult> {
  validateCollectionName(req.collection);
  if (!req.db || req.db.includes("\0")) {
    throw new QueryDeckError(`invalid database name: ${JSON.stringify(req.db)}`, "INVALID_IDENTIFIER", 400);
  }
  const target = `${req.db}.${req.collection}`;
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `mongo:create_collection ${target}`, target },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [
        { op: "insert", db: req.db, collection: req.collection },
      ]);
      if (actor.type === "agent") assertCollectionWritable(req.collection, guard.policy);
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      if (actor.type === "agent") {
        await assertMongoCollectionAccess(client, req.db, req.collection, guard.policy);
      }
      const started = Date.now();
      await client.db(req.db).createCollection(req.collection);
      const duration_ms = Date.now() - started;
      return { duration_ms, summary: `created collection ${target}`, result: { ok: true } };
    },
    (res) => res.summary,
  );
}

export async function dropCollection(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: DropCollectionInput,
): Promise<WriteResult> {
  validateCollectionName(req.collection);
  if (!req.db || req.db.includes("\0")) {
    throw new QueryDeckError(`invalid database name: ${JSON.stringify(req.db)}`, "INVALID_IDENTIFIER", 400);
  }
  const target = `${req.db}.${req.collection}`;
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `mongo:drop_collection ${target}`, target },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [
        { op: "delete", db: req.db, collection: req.collection },
      ]);
      if (actor.type === "agent") assertCollectionWritable(req.collection, guard.policy);
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      if (actor.type === "agent") {
        await assertMongoCollectionAccess(client, req.db, req.collection, guard.policy);
      }
      const started = Date.now();
      await client.db(req.db).dropCollection(req.collection);
      const duration_ms = Date.now() - started;
      return { duration_ms, summary: `dropped collection ${target}`, result: { ok: true } };
    },
    (res) => res.summary,
  );
}
