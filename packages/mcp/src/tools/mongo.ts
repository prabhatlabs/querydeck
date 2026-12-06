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
} from "@querydeck/mongo";
import type { MongoWriteOp } from "@querydeck/types";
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
    },
  ) {
    return JSON.stringify(await findDocs(db, actorOf(ctx), args.workspace, args));
  },
  async count(
    ctx: AgentCtx,
    args: { workspace: string; db: string; collection: string; filter?: Record<string, unknown>; estimated?: boolean },
  ) {
    return JSON.stringify(await countDocs(db, actorOf(ctx), args.workspace, args));
  },
  async distinct(
    ctx: AgentCtx,
    args: { workspace: string; db: string; collection: string; field: string; filter?: Record<string, unknown> },
  ) {
    return JSON.stringify(await distinctDocs(db, actorOf(ctx), args.workspace, args));
  },
  async aggregate(
    ctx: AgentCtx,
    args: { workspace: string; db: string; collection: string; pipeline: Record<string, unknown>[] },
  ) {
    return JSON.stringify(await aggregateDocs(db, actorOf(ctx), args.workspace, args));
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
};
