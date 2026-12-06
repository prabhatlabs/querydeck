// Structured Mongo writes through the shared pipeline. The MCP write tool calls THIS
// function; every write is policy-gated, confirmed when required, collection-pattern
// checked, capped by maxMatched/maxModified, and logged once.
import {
  QueryDeckError,
  assertWriteConfirmed,
  resolveMongoGuard,
  resolveWorkspaceForEngine,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, MongoWriteOp, WriteResult } from "@querydeck/types";
import { getClientForWorkspace } from "../connection/pool.js";
import { validateFilter, validateUpdate, validateDocument, assertCollectionWritable } from "../validation/pipeline.js";
import { serialize } from "./executor.js";

function requireFilter(filter: Record<string, unknown>, op: string): void {
  if (Object.keys(filter).length === 0) {
    throw QueryDeckError.blocked(`refusing ${op} with empty filter — would affect every document`, "BROAD_FILTER", 400);
  }
}

export async function writeDocs(
  db: Db,
  actor: Actor,
  workspaceId: string,
  op: MongoWriteOp,
  req: { db: string; collection: string; filter?: Record<string, unknown>; document?: unknown; update?: unknown },
): Promise<WriteResult> {
  const label = `mongo:${op} ${req.db}.${req.collection}`;
  return withQueryLog(
    db,
    {
      actor,
      workspaceId,
      operation: `${label} ${JSON.stringify(req.filter ?? {}).slice(0, 200)}`,
      target: `${req.db}.${req.collection}`,
    },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [{ op, db: req.db, collection: req.collection }]);
      const { limits, policy } = guard;
      const filter = req.filter ?? {};
      if (op !== "insert") requireFilter(filter, op);
      validateFilter(filter, actor.type === "agent" ? policy : undefined);
      if (op === "insert") validateDocument(req.document, actor.type === "agent" ? policy : undefined, req.collection);
      if (op === "update") validateUpdate(req.update, actor.type === "agent" ? policy : undefined);
      if (actor.type === "agent") {
        assertCollectionWritable(req.collection, policy);
        assertWriteConfirmed(db, actor, workspaceId, policy, {
          op,
          db: req.db,
          collection: req.collection,
          filter: req.filter ?? null,
          document: req.document ?? null,
          update: req.update ?? null,
        });
      }

      // Resolve (and decrypt) only AFTER binding+policy pass.
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl);
      if (actor.type === "agent" && policy.controls.objects.cappedCollectionsDeny) {
        const info = (await client.db(req.db).listCollections({ name: req.collection }).next()) as {
          options?: { capped?: boolean };
        } | null;
        if (info?.options?.capped) {
          throw QueryDeckError.blocked(
            `collection "${req.collection}" is capped and protected by policy`,
            "MONGO_CAPPED_COLLECTION",
            403,
          );
        }
      }
      const col = client.db(req.db).collection(req.collection);
      const started = Date.now();
      let summary = "";
      let result: unknown;

      if (op === "insert") {
        const r = await col.insertOne(req.document as Record<string, unknown>, { maxTimeMS: limits.timeoutMs });
        summary = `inserted ${String(r.insertedId)}`;
        result = r;
      } else {
        // Pre-count so a multi-write cannot exceed the policy cap.
        const matched = await col.countDocuments(filter, { maxTimeMS: limits.timeoutMs });
        if (matched > policy.mongo.writes.maxMatched) {
          throw QueryDeckError.blocked(
            `${op} would match ${matched} documents; policy allows ${policy.mongo.writes.maxMatched}`,
            "MONGO_WRITE_CAP",
            403,
          );
        }
        const multi = actor.type === "agent" ? policy.mongo.writes.multi : true;
        const upsert = actor.type === "agent" ? policy.mongo.writes.upsert : false;
        if (op === "update") {
          const r = multi
            ? await col.updateMany(filter, req.update as Record<string, unknown> | Record<string, unknown>[], {
                maxTimeMS: limits.timeoutMs,
                upsert,
              })
            : await col.updateOne(filter, req.update as Record<string, unknown> | Record<string, unknown>[], {
                maxTimeMS: limits.timeoutMs,
                upsert,
              });
          if (r.modifiedCount > policy.mongo.writes.maxModified) {
            throw QueryDeckError.blocked(
              `update modified ${r.modifiedCount} documents; policy allows ${policy.mongo.writes.maxModified}`,
              "MONGO_WRITE_CAP",
              403,
            );
          }
          summary = `matched ${r.matchedCount} modified ${r.modifiedCount}`;
          result = r;
        } else {
          const soft = actor.type === "agent" ? policy.mongo.writes.softDeleteField : null;
          if (soft) {
            // Soft-delete mode: never issue delete; mark the field instead.
            const r = multi
              ? await col.updateMany(filter, { $set: { [soft]: true } }, { maxTimeMS: limits.timeoutMs })
              : await col.updateOne(filter, { $set: { [soft]: true } }, { maxTimeMS: limits.timeoutMs });
            summary = `soft-deleted ${r.modifiedCount} document(s)`;
            result = r;
          } else {
            const r = multi
              ? await col.deleteMany(filter, { maxTimeMS: limits.timeoutMs })
              : await col.deleteOne(filter, { maxTimeMS: limits.timeoutMs });
            summary = `deleted ${r.deletedCount}`;
            result = r;
          }
        }
      }
      return { duration_ms: Date.now() - started, summary, result: serialize(result) };
    },
    (r) => r.summary,
  );
}
