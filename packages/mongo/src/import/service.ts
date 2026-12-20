// MongoDB bulk import through the shared pipeline. Human-only (web app route passes
// HUMAN_ACTOR; no MCP tool exists) and enforced defensively here. Payloads are CSV,
// a JSON array, or NDJSON; conflict handling is `_id`-based:
//   error  — rejects duplicate _id (within the payload or already stored) and rolls
//            back docs inserted by this import if the write fails mid-way;
//   skip   — ignores docs whose _id already exists (server-side $setOnInsert upsert);
//   upsert — replaces docs by _id (replaceOne upsert); docs without _id are inserted.
import {
  CsvParseError,
  QueryDeckError,
  assertHumanImport,
  importSummary,
  invalidImport,
  parseCsv,
  resolveMongoGuard,
  resolveWorkspaceForEngine,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, ImportResult, MongoImportInput } from "@querydeck/types";
import { ObjectId, type AnyBulkWriteOperation, type Document, type Filter } from "mongodb";
import { getClientForWorkspace } from "../connection/pool.js";
import { validateCollectionName } from "../collections/service.js";
import { validateDocument } from "../validation/pipeline.js";

export type MongoImportDoc = Record<string, unknown>;

const BATCH_SIZE = 500;
const ID_LOOKUP_BATCH = 1000;

/** Convert a CSV cell to a document value (optional simple type inference). */
export function inferMongoCsvValue(cell: string, inferTypes: boolean, emptyAsNull: boolean): unknown {
  if (emptyAsNull && cell === "") return null;
  if (!inferTypes) return cell;
  if (cell === "null") return null;
  if (cell === "true") return true;
  if (cell === "false") return false;
  // Reject leading zeros (zip codes, phone numbers) and non-finite values.
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(cell)) {
    const value = Number(cell);
    if (Number.isFinite(value)) return value;
  }
  return cell;
}

function isPlainObject(value: unknown): value is MongoImportDoc {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function parseJsonArray(data: string): MongoImportDoc[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch (err) {
    throw invalidImport(`invalid JSON: ${err instanceof Error ? err.message : "parse failed"}`);
  }
  if (!Array.isArray(parsed)) throw invalidImport("JSON import must be an array of objects");
  if (parsed.length === 0) throw invalidImport("no documents to import");
  return parsed.map((value, index) => {
    if (!isPlainObject(value)) throw invalidImport(`document ${index + 1} must be a JSON object`);
    return value;
  });
}

function parseNdjson(data: string): MongoImportDoc[] {
  const lines = data.split(/\r?\n/);
  const docs: MongoImportDoc[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (err) {
      throw invalidImport(`line ${i + 1}: invalid JSON: ${err instanceof Error ? err.message : "parse failed"}`);
    }
    if (!isPlainObject(parsed)) throw invalidImport(`line ${i + 1} must be a JSON object`);
    docs.push(parsed);
  }
  if (docs.length === 0) throw invalidImport("no documents to import");
  return docs;
}

function parseCsvDocs(
  data: string,
  requestedColumns: string[] | undefined,
  hasHeader: boolean,
  emptyAsNull: boolean,
  inferTypes: boolean,
): MongoImportDoc[] {
  let rawRows: string[][];
  try {
    rawRows = parseCsv(data);
  } catch (err) {
    if (err instanceof CsvParseError) throw invalidImport(`CSV parse error: ${err.message}`);
    throw invalidImport(`CSV parse error: ${err instanceof Error ? err.message : "parse failed"}`);
  }
  if (rawRows.length === 0) throw invalidImport("no rows to import");

  let fields: string[];
  let dataRows: string[][];
  let rowOffset: number;
  if (hasHeader) {
    fields = rawRows[0]!.map((header) => header.trim());
    if (fields.some((field) => field === "")) throw invalidImport("header row contains an empty field name");
    if (new Set(fields).size !== fields.length) throw invalidImport("header row contains duplicate field names");
    dataRows = rawRows.slice(1);
    rowOffset = 1;
  } else {
    if (!requestedColumns || requestedColumns.length === 0) {
      throw invalidImport("headerless CSV requires an explicit column list");
    }
    if (new Set(requestedColumns).size !== requestedColumns.length) {
      throw invalidImport("column list contains duplicates");
    }
    fields = requestedColumns;
    dataRows = rawRows;
    rowOffset = 0;
  }
  if (dataRows.length === 0) throw invalidImport("no rows to import");

  const docs: MongoImportDoc[] = [];
  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i]!;
    const rowNumber = i + rowOffset + 1;
    if (row.length !== fields.length) {
      throw invalidImport(
        `row ${rowNumber} has ${row.length} column${row.length === 1 ? "" : "s"}; expected ${fields.length}`,
      );
    }
    const doc: MongoImportDoc = {};
    for (let j = 0; j < fields.length; j++) {
      doc[fields[j]!] = inferMongoCsvValue(row[j]!, inferTypes, emptyAsNull);
    }
    docs.push(doc);
  }
  return docs;
}

/** Parse CSV / JSON array / NDJSON into documents (pure). */
export function parseMongoImportDocs(
  req: Pick<MongoImportInput, "format" | "data" | "columns" | "header" | "emptyAsNull" | "inferTypes">,
): MongoImportDoc[] {
  if (req.format === "json") return parseJsonArray(req.data);
  if (req.format === "ndjson") return parseNdjson(req.data);
  return parseCsvDocs(
    req.data,
    req.columns,
    req.header !== false,
    req.emptyAsNull !== false,
    req.inferTypes === true,
  );
}

export function validateMongoImportDocs(docs: MongoImportDoc[]): void {
  for (const doc of docs) validateDocument(doc);
}

function hasId(doc: MongoImportDoc): boolean {
  return Object.prototype.hasOwnProperty.call(doc, "_id");
}

function canonicalKey(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined";
  if (Array.isArray(value)) return `[${value.map(canonicalKey).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalKey(record[k])}`).join(",")}}`;
}

/** First duplicate explicit `_id` within the payload, or null (pure). */
export function findDuplicateMongoId(docs: MongoImportDoc[]): string | null {
  const seen = new Set<string>();
  for (const doc of docs) {
    if (!hasId(doc)) continue;
    const key = canonicalKey(doc._id);
    if (seen.has(key)) return key;
    seen.add(key);
  }
  return null;
}

export type MongoImportOp =
  | { kind: "insert"; doc: MongoImportDoc }
  | { kind: "skipIfExists"; id: unknown; doc: MongoImportDoc }
  | { kind: "upsertReplace"; id: unknown; doc: MongoImportDoc };

/** Translate docs + conflict mode into conflict-aware operations (pure). */
export function planMongoImportOps(docs: MongoImportDoc[], conflict: MongoImportInput["conflict"]): MongoImportOp[] {
  return docs.map((doc) => {
    if (!hasId(doc)) return { kind: "insert", doc };
    if (conflict === "upsert") return { kind: "upsertReplace", id: doc._id, doc };
    if (conflict === "skip") return { kind: "skipIfExists", id: doc._id, doc };
    return { kind: "insert", doc };
  });
}

/** Aggregate driver bulk-write counters into import counts (pure). */
export function summarizeMongoBulkCounters(
  conflict: MongoImportInput["conflict"],
  counters: { insertedCount: number; matchedCount: number; upsertedCount: number }[],
): { inserted: number; updated: number; skipped: number } {
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  for (const counter of counters) {
    if (conflict === "skip") {
      inserted += counter.insertedCount + counter.upsertedCount;
      skipped += counter.matchedCount;
    } else if (conflict === "upsert") {
      inserted += counter.insertedCount + counter.upsertedCount;
      updated += counter.matchedCount;
    } else {
      inserted += counter.insertedCount;
    }
  }
  return { inserted, updated, skipped };
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) chunks.push(items.slice(start, start + size));
  return chunks;
}

function mapMongoImportError(err: unknown): QueryDeckError | null {
  if (!err || typeof err !== "object") return null;
  const mongo = err as { code?: unknown; message?: unknown; name?: unknown };
  if (mongo.code === 11000) {
    return new QueryDeckError(
      `import conflict: ${typeof mongo.message === "string" ? mongo.message : "duplicate key"}`,
      "IMPORT_CONFLICT",
      409,
    );
  }
  if (
    typeof mongo.name === "string" &&
    (mongo.name === "MongoBulkWriteError" || mongo.name === "MongoServerError") &&
    typeof mongo.message === "string"
  ) {
    return new QueryDeckError(`import failed: ${mongo.message}`, "IMPORT_FAILED", 400);
  }
  return null;
}

export async function importCollectionDocs(
  db: Db,
  actor: Actor,
  workspaceId: string,
  req: Omit<MongoImportInput, "workspace">,
): Promise<ImportResult> {
  assertHumanImport(actor);
  validateCollectionName(req.collection);
  if (!req.db || req.db.includes("\0")) {
    throw new QueryDeckError(`invalid database name: ${JSON.stringify(req.db)}`, "INVALID_IMPORT", 400);
  }
  const target = `${req.db}.${req.collection}`;
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `mongo:import ${target}`, target },
    async () => {
      const guard = resolveMongoGuard(db, actor, workspaceId, [
        { op: "insert", db: req.db, collection: req.collection },
      ]);
      const docs = parseMongoImportDocs(req);
      validateMongoImportDocs(docs);

      const started = Date.now();
      const total = docs.length;
      let counts: { inserted: number; updated: number; skipped: number };

      if (req.conflict === "error") {
        // Validate duplicates before touching the collection, then write with ordered
        // inserts; on failure remove anything this import inserted (rollback).
        const duplicate = findDuplicateMongoId(docs);
        if (duplicate !== null) {
          throw new QueryDeckError(`import conflict: duplicate _id ${duplicate}`, "IMPORT_CONFLICT", 409);
        }
        const prepared = docs.map((doc) => (hasId(doc) ? doc : { _id: new ObjectId(), ...doc }));
        const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
        const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
        const col = client.db(req.db).collection(req.collection);
        const ids = prepared.map((doc) => doc._id);
        try {
          for (const idChunk of chunk(ids, ID_LOOKUP_BATCH)) {
            const existing = await col
              .find(
                { _id: { $in: idChunk } } as Filter<Document>,
                { projection: { _id: 1 }, maxTimeMS: guard.limits.timeoutMs },
              )
              .limit(1)
              .toArray();
            if (existing.length > 0) {
              throw new QueryDeckError("import conflict: a document with the same _id already exists", "IMPORT_CONFLICT", 409);
            }
          }
          try {
            for (const docChunk of chunk(prepared, BATCH_SIZE)) {
              await col.bulkWrite(
                docChunk.map((doc) => ({ insertOne: { document: doc } })),
                { ordered: true, maxTimeMS: guard.limits.timeoutMs },
              );
            }
          } catch (err) {
            await col
              .deleteMany({ _id: { $in: ids } } as Filter<Document>, { maxTimeMS: guard.limits.timeoutMs })
              .catch(() => {});
            throw mapMongoImportError(err) ?? err;
          }
        } catch (err) {
          throw mapMongoImportError(err) ?? err;
        }
        counts = { inserted: total, updated: 0, skipped: 0 };
      } else {
        const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "mongodb");
        const client = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
        const col = client.db(req.db).collection(req.collection);
        const ops = planMongoImportOps(docs, req.conflict);
        const counters: { insertedCount: number; matchedCount: number; upsertedCount: number }[] = [];
        try {
          for (const opChunk of chunk(ops, BATCH_SIZE)) {
            const result = await col.bulkWrite(
              opChunk.map((op): AnyBulkWriteOperation<Document> => {
                if (op.kind === "insert") return { insertOne: { document: op.doc } };
                const filter = { _id: op.id } as Filter<Document>;
                if (op.kind === "skipIfExists") {
                  const rest = { ...op.doc };
                  delete rest._id;
                  return {
                    updateOne: {
                      filter,
                      update: { $setOnInsert: rest },
                      upsert: true,
                    },
                  };
                }
                return {
                  replaceOne: { filter, replacement: op.doc, upsert: true },
                };
              }),
              { ordered: true, maxTimeMS: guard.limits.timeoutMs },
            );
            counters.push({
              insertedCount: result.insertedCount,
              matchedCount: result.matchedCount,
              upsertedCount: result.upsertedCount,
            });
          }
        } catch (err) {
          throw mapMongoImportError(err) ?? err;
        }
        counts = summarizeMongoBulkCounters(req.conflict, counters);
      }

      return {
        duration_ms: Date.now() - started,
        total,
        inserted: counts.inserted,
        updated: counts.updated,
        skipped: counts.skipped,
        summary: importSummary(counts),
      } satisfies ImportResult;
    },
    (result) => result.summary,
  );
}
