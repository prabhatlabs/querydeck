// Collection-kind policy checks (viewOnly / cappedCollectionsDeny) shared by all
// Mongo read, describe and write paths.
import { assertDangerousAllowed, evalMongoOperation, mongoObjectAllowed, QueryDeckError } from "@querydeck/core";
import type { Actor, MongoPolicy } from "@querydeck/types";
import type { MongoClient } from "mongodb";

export interface MongoCollectionMeta {
  name?: string;
  type?: string;
  options?: { capped?: boolean; [key: string]: unknown };
}

export async function getMongoCollectionMeta(
  client: MongoClient,
  dbName: string,
  collection: string,
): Promise<MongoCollectionMeta | null> {
  const mdb = client.db(dbName) as unknown as {
    listCollections?: (filter: unknown) => { next?: () => Promise<unknown> } | undefined;
  };
  if (typeof mdb.listCollections !== "function") return null;
  const cursor = mdb.listCollections({ name: collection });
  if (!cursor || typeof cursor.next !== "function") return null;
  const info = await cursor.next();
  return (info as MongoCollectionMeta | null) ?? null;
}

/**
 * Enforce objects.viewOnly (only Mongo views may be touched) and
 * objects.cappedCollectionsDeny (capped collections denied for all ops).
 * Called for agent actors after the policy guard; fails closed when metadata
 * cannot prove a view under viewOnly.
 */
export async function assertMongoCollectionAccess(
  client: MongoClient,
  dbName: string,
  collection: string,
  policy: MongoPolicy,
): Promise<void> {
  const viewOnly = policy.controls.objects.viewOnly;
  const cappedDeny = policy.controls.objects.cappedCollectionsDeny;
  if (!viewOnly && !cappedDeny) return;
  const info = await getMongoCollectionMeta(client, dbName, collection);
  if (viewOnly && info?.type !== "view") {
    throw QueryDeckError.blocked(
      `collection "${dbName}.${collection}" is not a view — this policy is view-only`,
      "VIEW_ONLY_DENIED",
      403,
    );
  }
  if (cappedDeny && info?.options?.capped) {
    throw QueryDeckError.blocked(
      `collection "${collection}" is capped and protected by policy`,
      "MONGO_CAPPED_COLLECTION",
      403,
    );
  }
}

/**
 * Policy-only checks for a `$lookup` / `$graphLookup` / `$unionWith` target:
 * operation scopes, object allow/deny and the dangerous cross-collection tier.
 * Used both at run time and when validating agent-authored saved views.
 */
export function assertMongoCrossCollectionPolicy(
  db: import("@querydeck/core").Db,
  actor: Actor,
  workspaceId: string,
  dbName: string,
  collection: string,
  policy: MongoPolicy,
): void {
  const scope = { db: dbName, collection };
  if (!evalMongoOperation(policy, "find", scope).allowed) {
    throw QueryDeckError.blocked(`find denied by agent policy (collection:${dbName}.${collection})`, "POLICY_DENIED", 403);
  }
  if (!mongoObjectAllowed(policy, scope)) {
    throw QueryDeckError.blocked(`object "${dbName}.${collection}" is not allowed by policy`, "OBJECT_DENIED", 403);
  }
  assertDangerousAllowed(db, actor, workspaceId, "mongodb", "crossCollection", scope);
}

/** Full target check including collection-kind metadata (viewOnly / capped). */
export async function assertMongoCrossCollectionAccess(
  db: import("@querydeck/core").Db,
  actor: Actor,
  workspaceId: string,
  client: MongoClient,
  dbName: string,
  collection: string,
  policy: MongoPolicy,
): Promise<void> {
  assertMongoCrossCollectionPolicy(db, actor, workspaceId, dbName, collection, policy);
  await assertMongoCollectionAccess(client, dbName, collection, policy);
}
