// Spike 1/5 — MongoDB connectivity (spec §8).
import { createMongoClient } from "../src/connection/client.js";

const URL =
  process.env.MONGO_URL ??
  process.env.MONGODB_URI ??
  "mongodb://querydeck:querydeck@127.0.0.1:27017/querydeck?authSource=admin";
console.log(`Connecting to ${URL.replace(/:[^:@/]+@/, ":***@").slice(0, 60)}...`);
const client = createMongoClient(URL);
try {
  await client.connect();
  console.log("PASS  mongo connected");
  const dbs = await client.db("admin").admin().listDatabases();
  console.log(`  databases: ${dbs.databases.map((d) => d.name).join(", ")}`);
  const db = client.db("querydeck");
  await db.collection("spike").insertOne({ ts: new Date(), hello: "querydeck" } as any);
  console.log(`  findOne: ${JSON.stringify(await db.collection("spike").findOne({}))}`);
  const agg = await db
    .collection("spike")
    .aggregate([{ $match: { hello: "querydeck" } }, { $count: "n" }])
    .toArray();
  console.log(`  aggregate ($match+$count): ${JSON.stringify(agg)}`);
  console.log("PASS  mongo find + aggregate work under Node/Bun");
} catch (e: any) {
  console.log("FAIL  mongo not reachable — docker run -d --name querydeck-mongo -p 27017:27017 mongo:7");
  console.log(`  error: ${e.message}`);
  process.exit(1);
} finally {
  await client.close().catch(() => {});
}
