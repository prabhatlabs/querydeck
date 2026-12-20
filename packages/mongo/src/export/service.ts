// Collection export (v2) for the human UI. Documents are streamed from a cursor with the
// viewer's filter, projection and sort, no document cap, and one audit entry when the
// download ends. CSV columns come from a sample of the matching documents because a
// streamed cursor cannot know every key up front (documented limitation).
import {
  assertDangerousAllowed,
  bindingTargetFor,
  errorMessage,
  logStreamOutcome,
  QueryDeckError,
  resolveMongoGuard,
  resolveWorkspaceForEngine,
  streamExport,
  type Db,
  type ExportStream,
} from "@querydeck/core";
import type { Actor, ExportFormat, MongoSortDir } from "@querydeck/types";
import { getClientForWorkspace } from "../connection/pool.js";
import { prepareMongoReadQuery, serialize } from "../query/executor.js";

const CSV_SAMPLE_SIZE = 1000;

/** Ordered union of top-level keys across documents (first-seen order). */
function docColumns(docs: Record<string, unknown>[]): string[] {
  const cols: string[] = [];
  for (const d of docs) {
    for (const k of Object.keys(d)) if (!cols.includes(k)) cols.push(k);
  }
  return cols;
}

interface ExportOpts {
  db: string;
  collection: string;
  format: ExportFormat;
  filter?: Record<string, unknown>;
  projection?: Record<string, unknown>;
  sort?: Record<string, MongoSortDir>;
}

export async function exportDocs(db: Db, actor: Actor, workspaceId: string, opts: ExportOpts): Promise<ExportStream> {
  const { db: dbName, collection, format } = opts;
  const started = Date.now();
  const entry = {
    actor,
    workspaceId,
    operation: `mongo:export ${dbName}.${collection} ${format}`,
    target: `${dbName}.${collection}`,
  };
  try {
    if (actor.type !== "human") {
      throw QueryDeckError.blocked("exports are available to the human UI only", "EXPORT_HUMAN_ONLY", 403);
    }
    assertDangerousAllowed(db, actor, workspaceId, "mongodb", "export");
    const { policy } = resolveMongoGuard(db, actor, workspaceId, [{ op: "find", db: dbName, collection }]);
    const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(
      db,
      workspaceId,
      "mongodb",
      bindingTargetFor(db, actor, workspaceId),
    );
    const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
    const col = client.db(dbName).collection(collection);
    // Same validation as find: the export honours the viewer's filter, projection and sort.
    const filter = prepareMongoReadQuery(opts, actor, policy);
    const find = () => col.find(filter, { projection: opts.projection, sort: opts.sort, batchSize: 1000 });
    const columns =
      format === "csv"
        ? docColumns(
            serialize(
              await col
                .find(filter, { projection: opts.projection, sort: opts.sort, limit: CSV_SAMPLE_SIZE })
                .toArray(),
            ) as Record<string, unknown>[],
          )
        : [];
    return streamExport({
      rows: cursorRows(find),
      columns,
      format,
      name: collection,
      onDone: ({ rows, error }) => logStreamOutcome(db, entry, { started, rows, summary: `${rows} documents`, error }),
    });
  } catch (err) {
    logStreamOutcome(db, entry, { started, error: err });
    throw err instanceof QueryDeckError ? err : new QueryDeckError(errorMessage(err), "OPERATION_FAILED", 500);
  }
}

async function* cursorRows(find: () => { close(): Promise<void> } & AsyncIterable<unknown>): AsyncGenerator<Record<string, unknown>> {
  const cursor = find();
  try {
    for await (const doc of cursor) yield serialize(doc) as Record<string, unknown>;
  } finally {
    await cursor.close();
  }
}
