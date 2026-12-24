// Mongo explorer (v2) through the shared pipeline: databases, collections, stats,
// indexes, sampled shape. Policy-gated (find/describe) and logged for humans AND agents.
// Object allow/deny and describe-sample masking apply to agents.
import {
  canBypassAgeWindow,
  getMongoPolicy,
  isMongoOperationAllowed,
  maskRows,
  mongoDatabaseListingAllowed,
  resolveMongoGuard,
  resolveWorkspaceForEngine,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import {
  inferMongoType,
  type Actor,
  type DatabaseRow,
  type CollectionRow,
  type DescribeCollection,
  type MongoSchemaGraph,
  type MongoSchemaCollection,
  type MongoSchemaField,
} from "@querydeck/types";
import { getClientForWorkspace } from "../connection/pool.js";
import { applyRowFilters, resolveMongoAgeFilter, serialize } from "../query/executor.js";
import { assertMongoCollectionAccess } from "../query/access.js";

function toIndexRows(indexes: { name?: string; key?: unknown; unique?: boolean }[]) {
  return indexes.map((i) => ({
    name: String(i.name),
    key: i.key as Record<string, unknown>,
    unique: !!i.unique,
  }));
}

export async function listDatabases(db: Db, actor: Actor, workspaceId: string): Promise<DatabaseRow[]> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: "mongo:list_databases" },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [{ op: "find", listing: true }]);
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const { databases } = await client.db("admin").admin().listDatabases();
      const policy = actor.type === "agent" ? guard.policy : null;
      // Least information: hide databases the agent's policy denies.
      return databases
        .filter((d) => !["local", "config"].includes(d.name))
        .filter((d) => !policy || mongoDatabaseListingAllowed(policy, d.name))
        .map((d) => ({ name: d.name, size_on_disk: d.sizeOnDisk ?? 0 }));
    },
    (r) => `${r.length} databases`,
  );
}

export async function listCollections(
  db: Db,
  actor: Actor,
  workspaceId: string,
  dbName: string,
): Promise<CollectionRow[]> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `mongo:list_collections ${dbName}` },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [{ op: "find", db: dbName, listing: true }]);
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const policy = actor.type === "agent" ? guard.policy : null;
      const hideCapped = !!policy?.controls.objects.cappedCollectionsDeny;
      const cols = await client
        .db(dbName)
        .listCollections({}, hideCapped ? {} : { nameOnly: true })
        .toArray();
      // Least information: hide collections the agent's policy denies; view-only hides collections.
      return cols
        .filter((c) => !hideCapped || (c as { options?: { capped?: boolean } }).options?.capped !== true)
        .filter((c) => !policy?.controls.objects.viewOnly || (c as { type?: string }).type === "view")
        .filter(
          (c) =>
            !policy ||
            isMongoOperationAllowed(db, actor, workspaceId, "find", { db: dbName, collection: c.name }),
        )
        .map((c) => ({ name: c.name }));
    },
    (r) => `${r.length} collections`,
  );
}

export async function describeCollection(
  db: Db,
  actor: Actor,
  workspaceId: string,
  dbName: string,
  collection: string,
): Promise<DescribeCollection> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `mongo:describe ${dbName}.${collection}`, target: `${dbName}.${collection}` },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [{ op: "describe", db: dbName, collection }]);
      const { limits, policy } = guard;
      const isAgent = actor.type === "agent";
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const mdb = client.db(dbName);
      const col = mdb.collection(collection);
      if (isAgent) await assertMongoCollectionAccess(client, dbName, collection, policy);
      const showStats = !isAgent || policy.mongo.describe.stats;
      const showIndexes = !isAgent || policy.mongo.describe.indexMetadata;
      const sampleSize = isAgent
        ? Math.min(boundedSampleSize(policy.mongo.describe.sampleSize), limits.maxPageSize, limits.maxRows)
        : 3;
      const stats = showStats ? await mdb.command({ collStats: collection }).catch(() => null) : null;
      const indexes = showIndexes ? await col.listIndexes().toArray() : [];
      let sampleFilter: Record<string, unknown> = {};
      if (isAgent) {
        const bypassAge = canBypassAgeWindow(guard, "describe", { db: dbName, collection });
        const ageFilter = await resolveMongoAgeFilter(col, policy, limits.timeoutMs, bypassAge);
        sampleFilter = applyRowFilters({}, policy, ageFilter ? [ageFilter] : []);
      }
      const sample =
        sampleSize > 0
          ? await col
              .find(sampleFilter, {
                limit: sampleSize,
                maxTimeMS: limits.timeoutMs,
                ...(isAgent
                  ? { readPreference: policy.mongo.find.readPreference, allowDiskUse: policy.mongo.find.allowDiskUse }
                  : {}),
              })
              .toArray()
          : [];
      const pii = policy.controls.rows.piiClasses[collection];
      const sampleDocs =
        isAgent && sampleSize > 0
          ? maskRows(
              serialize(sample) as Record<string, unknown>[],
              { ...policy.controls.fields, mode: policy.mongo.describe.profile },
              collection,
              "sample",
              pii,
            )
          : (serialize(sample) as Record<string, unknown>[]);
      return {
        namespace: `${dbName}.${collection}`,
        count: typeof stats?.count === "number" ? stats.count : null,
        size_bytes: typeof stats?.size === "number" ? stats.size : null,
        avg_obj_size: typeof stats?.avgObjSize === "number" ? stats.avgObjSize : null,
        indexes: toIndexRows(indexes),
        sample: sampleDocs,
      };
    },
    (d) => `${d.indexes.length} indexes`,
  );
}

function boundedSampleSize(n: number): number {
  return Math.max(0, Math.min(1000, Math.floor(n)));
}

export async function describeSchemaGraph(
  db: Db,
  actor: Actor,
  workspaceId: string,
  dbName: string,
): Promise<MongoSchemaGraph> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `mongo:schema_graph ${dbName}` },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [{ op: "find", db: dbName, listing: true }]);
      const policy = actor.type === "agent" ? guard.policy : getMongoPolicy(db, "local", workspaceId);
      const showIndexes = actor.type !== "agent" || policy.mongo.describe.indexMetadata;
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const mdb = client.db(dbName);
      const cols = await mdb.listCollections({}, {}).toArray();
      const collections: MongoSchemaCollection[] = [];
      for (const c of cols) {
        const name = String(c.name);
        const info = c as { type?: string; options?: { capped?: boolean } };
        if (actor.type === "agent") {
          if (policy.controls.objects.viewOnly && info.type !== "view") continue;
          if (policy.controls.objects.cappedCollectionsDeny && info.options?.capped) continue;
        }
        // Object and collection-level denies must also apply to sampled schema reads.
        if (
          actor.type === "agent" &&
          !isMongoOperationAllowed(db, actor, workspaceId, "find", { db: dbName, collection: name })
        )
          continue;
        const col = mdb.collection(name);
        const indexes = showIndexes ? await col.listIndexes().toArray() : [];
        const sample = await col
          .find({})
          .limit(5)
          .toArray()
          .catch(() => []);
        const fieldMap = new Map<string, Set<string>>();
        for (const doc of sample) {
          for (const [k, v] of Object.entries(doc ?? {})) {
            if (!fieldMap.has(k)) fieldMap.set(k, new Set());
            fieldMap.get(k)!.add(inferMongoType(v));
          }
        }
        const fields: MongoSchemaField[] = [...fieldMap.entries()]
          .map(([name, types]) => ({
            name,
            types: [...types].sort(),
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        collections.push({ name, fields, indexes: toIndexRows(indexes) });
      }
      collections.sort((a, b) => a.name.localeCompare(b.name));
      return { db: dbName, collections };
    },
    (g) => `${g.collections.length} collections`,
  );
}
