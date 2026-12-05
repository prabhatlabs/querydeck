// Collection export (spec §8 parity with SQL export) through the shared pipeline:
// policy-gated, capped with an explicit truncation flag, logged as ONE operation.
// CSV assembly/escaping lives in @querydeck/core (shared with the SQL slice).
import { guardMongo, resolveWorkspaceForEngine, toCsv, withQueryLog, type Db } from "@querydeck/core";
import type { Actor, ExportFormat, ExportPayload } from "@querydeck/types";
import { getClientForWorkspace } from "../connection/pool.js";
import { serialize } from "../query/executor.js";

/** Ordered union of top-level keys across documents (first-seen order). */
export function docColumns(docs: Record<string, unknown>[]): string[] {
  const cols: string[] = [];
  for (const d of docs) {
    for (const k of Object.keys(d)) if (!cols.includes(k)) cols.push(k);
  }
  return cols;
}

function safeFilename(name: string, ext: string): string {
  return `${name.replace(/[^\w.-]/g, "_")}.${ext}`;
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
      const truncated = total > docs.length;
      const body = format === "json" ? JSON.stringify(docs, null, 2) : toCsv(docColumns(docs), docs);
      return {
        body,
        contentType: format === "json" ? "application/json" : "text/csv",
        filename: safeFilename(collection, format),
        truncated,
      };
    },
    (p) => `${p.truncated ? "truncated " : ""}${p.contentType}`,
  );
}
