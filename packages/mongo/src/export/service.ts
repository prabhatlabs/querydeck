// Collection export (spec §8 parity with SQL export) through the shared pipeline:
// policy-gated, capped with an explicit truncation flag, logged as ONE operation.
// CSV assembly/escaping lives in @querydeck/core (shared with the SQL slice).
import { buildExportPayload, guardMongo, resolveWorkspaceForEngine, withQueryLog, type Db } from "@querydeck/core";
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
    { actor, workspaceId, operation: `mongo:export ${dbName}.${collection} ${format}` },
    async () => {
      const limits = guardMongo(db, actor, workspaceId, [{ op: "find", db: dbName, collection }]);
      // Resolve (and decrypt) only AFTER binding+policy pass.
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
      const client = getClientForWorkspace(workspaceId, uri, ssl);
      const col = client.db(dbName).collection(collection);
      const docs = serialize(await col.find({}).limit(limits.maxRows).maxTimeMS(limits.timeoutMs).toArray()) as Record<
        string,
        unknown
      >[];
      const total = await col.countDocuments({}, { maxTimeMS: limits.timeoutMs });
      return buildExportPayload({
        rows: docs,
        columns: docColumns(docs),
        format,
        name: collection,
        total,
      });
    },
    (p) => `${p.truncated ? "truncated " : ""}${p.contentType}`,
  );
}
