// Mongo explorer (spec §8.1) through the shared pipeline: databases, collections,
// stats, indexes, sampled shape. Policy-gated (find) and logged for humans AND agents.
// Indexes come from listIndexes() — collStats returns nindexes/indexSizes, NOT an
// indexes array, so the old code always produced an empty list.
import { guardMongo, isMongoOperationAllowed, resolveWorkspaceForEngine, withQueryLog, type Db } from "@querydeck/core";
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
import { serialize } from "../query/executor.js";

export async function listDatabases(db: Db, actor: Actor, workspaceId: string): Promise<DatabaseRow[]> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: "mongo:list_databases" },
    async () => {
      guardMongo(db, actor, workspaceId, [{ op: "find" }]);
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl);
      const { databases } = await client.db("admin").admin().listDatabases();
      // Least information: hide databases the agent's policy denies.
      return databases
        .filter((d) => !["local", "config"].includes(d.name))
        .filter((d) => isMongoOperationAllowed(db, actor, workspaceId, "find", { db: d.name }))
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
      guardMongo(db, actor, workspaceId, [{ op: "find", db: dbName }]);
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl);
      const cols = await client.db(dbName).listCollections({}, { nameOnly: true }).toArray();
      // Least information: hide collections the agent's policy denies.
      return cols
        .filter((c) => isMongoOperationAllowed(db, actor, workspaceId, "find", { db: dbName, collection: c.name }))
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
    { actor, workspaceId, operation: `mongo:describe ${dbName}.${collection}` },
    async () => {
      const limits = guardMongo(db, actor, workspaceId, [{ op: "find", db: dbName, collection }]);
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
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
        indexes: indexes.map((i) => ({
          name: String(i.name),
          key: i.key as Record<string, unknown>,
          unique: !!i.unique,
        })),
        sample: serialize(sample) as Record<string, unknown>[],
      };
    },
    (d) => `${d.indexes.length} indexes`,
  );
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
      guardMongo(db, actor, workspaceId, [{ op: "find", db: dbName }]);
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl);
      const mdb = client.db(dbName);
      const cols = await mdb.listCollections({}, { nameOnly: true }).toArray();
      const collections: MongoSchemaCollection[] = [];
      for (const c of cols) {
        const name = String(c.name);
        // Collection-level denies must also apply to sampled schema reads.
        if (!isMongoOperationAllowed(db, actor, workspaceId, "find", { db: dbName, collection: name })) continue;
        const col = mdb.collection(name);
        const indexes = await col.listIndexes().toArray();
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
        collections.push({
          name,
          fields,
          indexes: indexes.map((i) => ({
            name: String(i.name),
            key: i.key as Record<string, unknown>,
            unique: !!i.unique,
          })),
        });
      }
      collections.sort((a, b) => a.name.localeCompare(b.name));
      return { db: dbName, collections };
    },
    (g) => `${g.collections.length} collections`,
  );
}
