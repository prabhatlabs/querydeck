// Mongo explorer (spec §8.1): databases, collections, stats, sampled shape.
import type { MongoClient } from "mongodb";
import { getMongoClientForWorkspace } from "../connection/pool.js";

export async function listDatabases(workspaceId: string, uri: string) {
  const client = getMongoClientForWorkspace(workspaceId, uri);
  const { databases } = await client.db("admin").admin().listDatabases();
  return databases.filter((d) => !["local", "config"].includes(d.name)).map((d) => ({ name: d.name, size_on_disk: d.sizeOnDisk }));
}

export async function listCollections(workspaceId: string, uri: string, dbName: string) {
  const client = getMongoClientForWorkspace(workspaceId, uri);
  const cols = await client.db(dbName).listCollections({}, { nameOnly: true }).toArray();
  return cols.map((c) => ({ name: c.name }));
}

export async function describeCollection(workspaceId: string, uri: string, dbName: string, collection: string) {
  const client = getMongoClientForWorkspace(workspaceId, uri);
  const db = client.db(dbName);
  const stats: any = await db.command({ collStats: collection }).catch(() => ({}));
  const sample = await db.collection(collection).find({}).limit(3).toArray();
  return {
    namespace: `${dbName}.${collection}`,
    count: stats.count ?? null,
    size_bytes: stats.size ?? null,
    avg_obj_size: stats.avgObjSize ?? null,
    indexes: (stats.indexes ?? []).map((i: any) => ({ name: i.name, key: i.key, unique: !!i.unique })),
    sample: JSON.parse(JSON.stringify(sample ?? [])),
  };
}
