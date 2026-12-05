// Structured Mongo writes through the shared pipeline. The MCP write tool calls THIS
// function (it used to bypass it with a local re-implementation that skipped filter
// validation, the broad-filter guard and failure logging). The old "Phase 2" agent
// block is gone: agent writes are policy-gated by guardMongo like every other op.
import { QueryDeckError, guardMongo, resolveWorkspaceForEngine, withQueryLog, type Db } from "@querydeck/core";
import type { Actor, MongoWriteOp, WriteResult } from "@querydeck/types";
import { getClientForWorkspace } from "../connection/pool.js";
import { validateFilter, validateUpdate, validateDocument, isBroadFilter } from "../validation/pipeline.js";
import { serialize } from "./executor.js";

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
    { actor, workspaceId, operation: `${label} ${JSON.stringify(req.filter ?? {}).slice(0, 200)}` },
    async () => {
      const limits = guardMongo(db, actor, workspaceId, [{ op, db: req.db, collection: req.collection }]);
      const filter = req.filter ?? {};
      validateFilter(filter);
      if ((op === "update" || op === "delete") && isBroadFilter(filter)) {
        throw QueryDeckError.blocked(
          `refusing ${op} with empty filter — would affect every document`,
          "BROAD_FILTER",
          400,
        );
      }
      if (op === "insert") validateDocument(req.document);
      if (op === "update") validateUpdate(req.update);

      // Resolve (and decrypt) only AFTER binding+policy pass.
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl);
      const col = client.db(req.db).collection(req.collection);
      const started = Date.now();
      let summary = "";
      let result: unknown;
      if (op === "insert") {
        const r = await col.insertOne(req.document as Record<string, unknown>, { maxTimeMS: limits.timeoutMs });
        summary = `inserted ${String(r.insertedId)}`;
        result = r;
      } else if (op === "update") {
        const r = await col.updateMany(filter, req.update as Record<string, unknown> | Record<string, unknown>[], {
          maxTimeMS: limits.timeoutMs,
        });
        summary = `matched ${r.matchedCount} modified ${r.modifiedCount}`;
        result = r;
      } else {
        const r = await col.deleteMany(filter, { maxTimeMS: limits.timeoutMs });
        summary = `deleted ${r.deletedCount}`;
        result = r;
      }
      return { duration_ms: Date.now() - started, summary, result: serialize(result) };
    },
    (r) => r.summary,
  );
}
