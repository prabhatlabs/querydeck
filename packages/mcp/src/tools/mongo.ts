// Mongo MCP tools — thin adapters over @querydeck/mongo services. The write tool calls
// writeDocs (the old local writeDocsCompat bypassed filter validation, the
// broad-filter guard and failure logging — deleted).
import {
  listDatabases,
  listCollections,
  describeCollection,
  findDocs,
  countDocs,
  distinctDocs,
  aggregateDocs,
  writeDocs,
  createCollection,
  dropCollection,
  createIndex,
  dropIndex,
  dropDatabase,
  renameCollection,
  explainDocs,
} from "@querydeck/mongo";
import type { MongoIndexKey, MongoWriteOp } from "@querydeck/types";
import { db, actorOf, type AgentCtx } from "./context.js";

export const mongoTools = {
  async list_databases(ctx: AgentCtx, args: { workspace: string }) {
    return JSON.stringify(await listDatabases(db, actorOf(ctx), args.workspace));
  },
  async list_collections(ctx: AgentCtx, args: { workspace: string; db: string }) {
    return JSON.stringify(await listCollections(db, actorOf(ctx), args.workspace, args.db));
  },
  async describe_collection(ctx: AgentCtx, args: { workspace: string; db: string; collection: string }) {
    return JSON.stringify(await describeCollection(db, actorOf(ctx), args.workspace, args.db, args.collection));
  },
  async find(
    ctx: AgentCtx,
    args: {
      workspace: string;
      db: string;
      collection: string;
      filter?: Record<string, unknown>;
      projection?: Record<string, unknown>;
      sort?: Record<string, 1 | -1>;
      hint?: Record<string, 1 | -1>;
      limit?: number;
      skip?: number;
      requestId?: string;
    },
  ) {
    return JSON.stringify(await findDocs(db, actorOf(ctx), args.workspace, args, args.requestId));
  },
  async count(
    ctx: AgentCtx,
    args: {
      workspace: string;
      db: string;
      collection: string;
      filter?: Record<string, unknown>;
      estimated?: boolean;
      requestId?: string;
    },
  ) {
    return JSON.stringify(await countDocs(db, actorOf(ctx), args.workspace, args, args.requestId));
  },
  async distinct(
    ctx: AgentCtx,
    args: {
      workspace: string;
      db: string;
      collection: string;
      field: string;
      filter?: Record<string, unknown>;
      requestId?: string;
    },
  ) {
    return JSON.stringify(await distinctDocs(db, actorOf(ctx), args.workspace, args, args.requestId));
  },
  async aggregate(
    ctx: AgentCtx,
    args: {
      workspace: string;
      db: string;
      collection: string;
      pipeline: Record<string, unknown>[];
      requestId?: string;
    },
  ) {
    return JSON.stringify(await aggregateDocs(db, actorOf(ctx), args.workspace, args, args.requestId));
  },
  async write(
    ctx: AgentCtx,
    args: {
      workspace: string;
      op: MongoWriteOp;
      db: string;
      collection: string;
      filter?: Record<string, unknown>;
      document?: unknown;
      update?: unknown;
    },
  ) {
    return JSON.stringify(await writeDocs(db, actorOf(ctx), args.workspace, args.op, args));
  },
  async explain(
    ctx: AgentCtx,
    args: {
      workspace: string;
      db: string;
      collection: string;
      mode: "find" | "aggregate";
      filter?: Record<string, unknown>;
      projection?: Record<string, unknown>;
      sort?: Record<string, 1 | -1>;
      pipeline?: Record<string, unknown>[];
      requestId?: string;
    },
  ) {
    return JSON.stringify(await explainDocs(db, actorOf(ctx), args.workspace, args, args.requestId));
  },
  async create_collection(ctx: AgentCtx, args: { workspace: string; db: string; collection: string }) {
    return JSON.stringify(
      await createCollection(db, actorOf(ctx), args.workspace, { db: args.db, collection: args.collection }),
    );
  },
  async drop_collection(ctx: AgentCtx, args: { workspace: string; db: string; collection: string }) {
    return JSON.stringify(
      await dropCollection(db, actorOf(ctx), args.workspace, { db: args.db, collection: args.collection }),
    );
  },
  async create_index(
    ctx: AgentCtx,
    args: {
      workspace: string;
      db: string;
      collection: string;
      name?: string;
      keys: MongoIndexKey[];
      unique?: boolean;
    },
  ) {
    return JSON.stringify(
      await createIndex(db, actorOf(ctx), args.workspace, {
        db: args.db,
        collection: args.collection,
        name: args.name,
        keys: args.keys,
        unique: args.unique,
      }),
    );
  },
  async drop_index(ctx: AgentCtx, args: { workspace: string; db: string; collection: string; name: string }) {
    return JSON.stringify(
      await dropIndex(db, actorOf(ctx), args.workspace, {
        db: args.db,
        collection: args.collection,
        name: args.name,
      }),
    );
  },
  async drop_database(ctx: AgentCtx, args: { workspace: string; db: string }) {
    return JSON.stringify(await dropDatabase(db, actorOf(ctx), args.workspace, { db: args.db }));
  },
  async rename_collection(
    ctx: AgentCtx,
    args: { workspace: string; db: string; collection: string; newName: string },
  ) {
    return JSON.stringify(
      await renameCollection(db, actorOf(ctx), args.workspace, {
        db: args.db,
        collection: args.collection,
        newName: args.newName,
      }),
    );
  },
};
