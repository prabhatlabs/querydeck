// Structured Mongo writes through the shared pipeline. The MCP write tool calls THIS
// function; every write is policy-gated, collection-pattern checked, capped by
// maxMatched/maxModified, and logged once.
import {
  QueryDeckError,
  canBypassAgeWindow,
  resolveMongoGuard,
  resolveWorkspaceForEngine,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, MongoWriteOp, WriteResult } from "@querydeck/types";
import { getClientForWorkspace } from "../connection/pool.js";
import {
  validateFilter,
  validateUpdate,
  validateDocument,
  assertCollectionWritable,
  isReplacementUpdate,
} from "../validation/pipeline.js";
import { applyRowFilters, mongoFilterHash, resolveMongoAgeFilter, serialize } from "./executor.js";
import { assertMongoCollectionAccess } from "./access.js";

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
      filterHash: op === "insert" ? mongoFilterHash(req.document ?? {}) : mongoFilterHash(req.filter ?? {}),
    },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [{ op, db: req.db, collection: req.collection }]);
      const { limits, policy } = guard;
      const rawFilter = req.filter ?? {};
      if (op !== "insert") requireFilter(rawFilter, op);
      validateFilter(rawFilter, actor.type === "agent" ? policy : undefined);
      if (op === "insert") validateDocument(req.document, actor.type === "agent" ? policy : undefined, req.collection);
      if (op === "update") validateUpdate(req.update, actor.type === "agent" ? policy : undefined);
      if (actor.type === "agent") {
        assertCollectionWritable(req.collection, policy);
      }

      // Resolve (and decrypt) only AFTER binding+policy pass.
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const col = client.db(req.db).collection(req.collection);
      if (actor.type === "agent") {
        await assertMongoCollectionAccess(client, req.db, req.collection, policy);
      }

      let filter = rawFilter;
      if (op !== "insert" && actor.type === "agent") {
        filter = applyRowFilters(rawFilter, policy);
        const bypassAge = canBypassAgeWindow(guard, op, { db: req.db, collection: req.collection });
        const ageFilter = await resolveMongoAgeFilter(col, policy, limits.timeoutMs, bypassAge);
        if (ageFilter) filter = applyRowFilters(rawFilter, policy, [ageFilter]);
      }

      const started = Date.now();
      let summary = "";
      let result: unknown;

      if (op === "insert") {
        const r = await col.insertOne(req.document as Record<string, unknown>, { maxTimeMS: limits.timeoutMs });
        summary = `inserted ${String(r.insertedId)}`;
        result = r;
      } else {
        const multi = actor.type === "agent" ? policy.mongo.writes.multi : true;
        const upsert = actor.type === "agent" ? policy.mongo.writes.upsert : false;
        const soft = actor.type === "agent" ? policy.mongo.writes.softDeleteField : null;
        // Pre-count with row filters/age window and reject BEFORE any mutation when
        // either the matched cap or (for multi/soft-delete) the modified cap would
        // be exceeded — never partially mutate.
        const matched = await col.countDocuments(filter, { maxTimeMS: limits.timeoutMs });
        if (matched > policy.mongo.writes.maxMatched) {
          throw QueryDeckError.blocked(
            `${op} would match ${matched} documents; policy allows ${policy.mongo.writes.maxMatched}`,
            "MONGO_WRITE_CAP",
            403,
          );
        }
        if (multi && matched > policy.mongo.writes.maxModified) {
          throw QueryDeckError.blocked(
            `${op} could modify ${matched} documents; policy allows ${policy.mongo.writes.maxModified}`,
            "MONGO_WRITE_CAP",
            403,
          );
        }
        if (op === "update") {
          if (isReplacementUpdate(req.update)) {
            if (multi && actor.type === "agent") {
              throw QueryDeckError.blocked(
                "replacement updates only support a single document — disable writes.multi",
                "MONGO_REPLACEMENT_DENIED",
                403,
              );
            }
            // The Node driver rejects replacement documents in updateOne/updateMany;
            // replacement mode requires replaceOne semantics.
            const r = await col.replaceOne(filter, req.update as Record<string, unknown>, {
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
          }
        } else {
          if (soft) {
            // Soft-delete mode: never issue delete; mark the field instead.
            const r = multi
              ? await col.updateMany(filter, { $set: { [soft]: true } }, { maxTimeMS: limits.timeoutMs })
              : await col.updateOne(filter, { $set: { [soft]: true } }, { maxTimeMS: limits.timeoutMs });
            if (r.modifiedCount > policy.mongo.writes.maxModified) {
              throw QueryDeckError.blocked(
                `soft-delete modified ${r.modifiedCount} documents; policy allows ${policy.mongo.writes.maxModified}`,
                "MONGO_WRITE_CAP",
                403,
              );
            }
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
