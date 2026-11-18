// Mongo explorer (spec §8.1) through the shared pipeline: databases, collections,
// stats, indexes, sampled shape. Policy-gated (find) and logged for humans AND agents.
// Indexes come from listIndexes() — collStats returns nindexes/indexSizes, NOT an
// indexes array, so the old code always produced an empty list.
import { guardMongo, resolveWorkspaceForEngine, withQueryLog, type Db } from "@dbhub/core";
import type { Actor, DatabaseRow, CollectionRow, DescribeCollection } from "@dbhub/types";
import { getClientForWorkspace } from "../connection/pool.js";
import { serialize } from "../query/executor.js";

export async function listDatabases(db: Db, actor: Actor, workspaceId: string): Promise<DatabaseRow[]> {
  const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
  return withQueryLog(db, { actor, workspaceId, operation: "mongo:list_databases" }, async () => {
    guardMongo(db, actor, workspaceId, [{ op: "find" }]);
    const client = getClientForWorkspace(workspaceId, uri, ssl);
    const { databases } = await client.db("admin").admin().listDatabases();
    return databases.filter((d) => !["local", "config"].includes(d.name)).map((d) => ({ name: d.name, size_on_disk: d.sizeOnDisk ?? 0 }));
  }, (r) => `${r.length} databases`);
}

export async function listCollections(db: Db, actor: Actor, workspaceId: string, dbName: string): Promise<CollectionRow[]> {
  const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
  return withQueryLog(db, { actor, workspaceId, operation: `mongo:list_collections ${dbName}` }, async () => {
    guardMongo(db, actor, workspaceId, [{ op: "find", db: dbName }]);
    const client = getClientForWorkspace(workspaceId, uri, ssl);
    const cols = await client.db(dbName).listCollections({}, { nameOnly: true }).toArray();
    return cols.map((c) => ({ name: c.name }));
  }, (r) => `${r.length} collections`);
}

export async function describeCollection(db: Db, actor: Actor, workspaceId: string, dbName: string, collection: string): Promise<DescribeCollection> {
  const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
  return withQueryLog(db, { actor, workspaceId, operation: `mongo:describe ${dbName}.${collection}` }, async () => {
    const limits = guardMongo(db, actor, workspaceId, [{ op: "find", db: dbName, collection }]);
    const client = getClientForWorkspace(workspaceId, uri, ssl);
    const mdb = client.db(dbName);
    const col = mdb.collection(collection);
    const stats = await mdb.command({ collStats: collection }).catch(() => null);
    const indexes = await col.listIndexes().toArray();
    const sample = await col.find({}).limit(3).maxTimeMS(limits.timeoutMs).toArray();
    return {
      namespace: `${dbName}.${collection}`,
      count: typeof stats?.count === "number" ? stats.count : null,
      size_bytes: typeof stats?.size === "number" ? stats.size : null,
      avg_obj_size: typeof stats?.avgObjSize === "number" ? stats.avgObjSize : null,
      indexes: indexes.map((i) => ({ name: String(i.name), key: i.key as Record<string, unknown>, unique: !!i.unique })),
      sample: serialize(sample) as Record<string, unknown>[],
    };
  }, (d) => `${d.indexes.length} indexes`);
}
