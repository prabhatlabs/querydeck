// Collection export (v2) through the shared pipeline: policy-gated, dangerous-export
// gate, field masking, capped with an explicit truncation flag, logged once.
import {
  assertDangerousAllowed,
  bindingTargetFor,
  buildExportPayload,
  maskRows,
  resolveMongoGuard,
  resolveWorkspaceForEngine,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, ExportFormat, ExportPayload } from "@querydeck/types";
import { getClientForWorkspace } from "../connection/pool.js";
import { serialize } from "../query/executor.js";

/** Ordered union of top-level keys across documents (first-seen order). */
function docColumns(docs: Record<string, unknown>[]): string[] {
  const cols: string[] = [];
  for (const d of docs) {
    for (const k of Object.keys(d)) if (!cols.includes(k)) cols.push(k);
  }
  return cols;
}

export async function exportDocs(
  db: Db,
  actor: Actor,
  workspaceId: string,
  opts: { db: string; collection: string; format: ExportFormat },
): Promise<ExportPayload> {
  const { db: dbName, collection, format } = opts;
  return withQueryLog(
    db,
    {
      actor,
      workspaceId,
      operation: `mongo:export ${dbName}.${collection} ${format}`,
      target: `${dbName}.${collection}`,
    },
    async () => {
      assertDangerousAllowed(db, actor, workspaceId, "mongodb", "export");
      const { limits, policy } = resolveMongoGuard(db, actor, workspaceId, [{ op: "find", db: dbName, collection }]);
      // Resolve (and decrypt) only AFTER binding+policy pass.
      const { uri, ssl, connectTimeoutMs } = resolveWorkspaceForEngine(
        db,
        workspaceId,
        "mongodb",
        bindingTargetFor(db, actor, workspaceId),
      );
      const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs);
      const col = client.db(dbName).collection(collection);
      const docs = serialize(await col.find({}).limit(limits.maxRows).maxTimeMS(limits.timeoutMs).toArray()) as Record<
        string,
        unknown
      >[];
      const total = await col.countDocuments({}, { maxTimeMS: limits.timeoutMs });
      const pii = policy.controls.rows.piiClasses[collection];
      const visible = actor.type === "agent" ? maskRows(docs, policy.controls.fields, collection, "export", pii) : docs;
      return buildExportPayload({
        rows: visible,
        columns: docColumns(visible),
        format,
        name: collection,
        total,
      });
    },
    (p) => `${p.truncated ? "truncated " : ""}${p.contentType}`,
  );
}
