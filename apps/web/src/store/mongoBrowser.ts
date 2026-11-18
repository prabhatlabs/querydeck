import { create } from "zustand";
import { api } from "../lib/api";
import type { DatabaseRow, CollectionRow, DescribeCollection, FindResponse, MongoWriteOp } from "@dbhub/types";

export type MongoBrowserStatus = "idle" | "loading" | "success" | "error";

type MongoBrowserState = {
  workspaceId: string | null;
  databases: DatabaseRow[];
  collections: CollectionRow[];
  currentDb: string | null;
  currentCollection: string | null;
  describe: DescribeCollection | null;
  findResult: FindResponse | null;
  countResult: number | null;
  aggregateResult: FindResponse | null;
  status: MongoBrowserStatus;
  error: string | null;
  findParams: { filter: string; projection: string; sort: string; limit: number; skip: number };
  setWorkspace: (id: string | null) => void;
  fetchDatabases: (w: string) => Promise<void>;
  fetchCollections: (w: string, db: string) => Promise<void>;
  fetchDescribe: (w: string, db: string, collection: string) => Promise<void>;
  runFind: (w: string, db: string, collection: string) => Promise<void>;
  runAggregate: (w: string, db: string, collection: string, pipeline: Record<string, unknown>[]) => Promise<void>;
  fetchCount: (w: string, db: string, collection: string) => Promise<void>;
  setFindParam: (patch: Partial<MongoBrowserState["findParams"]>) => void;
  write: (w: string, op: MongoWriteOp, db: string, collection: string, body: { filter?: Record<string, unknown>; document?: unknown; update?: unknown }) => Promise<void>;
  clear: () => void;
};

const defaultFindParams = { filter: "{}", projection: "", sort: "", limit: 100, skip: 0 };

export const useMongoBrowserStore = create<MongoBrowserState>((set, get) => ({
  workspaceId: null,
  databases: [],
  collections: [],
  currentDb: null,
  currentCollection: null,
  describe: null,
  findResult: null,
  countResult: null,
  aggregateResult: null,
  status: "idle",
  error: null,
  findParams: { ...defaultFindParams },

  setWorkspace: (id) => {
    if (get().workspaceId === id) return;
    set({
      workspaceId: id,
      databases: [],
      collections: [],
      currentDb: null,
      currentCollection: null,
      describe: null,
      findResult: null,
      countResult: null,
      aggregateResult: null,
      status: "idle",
      error: null,
      findParams: { ...defaultFindParams },
    });
  },

  fetchDatabases: async (w) => {
    if (get().workspaceId !== w) {
      set({
        workspaceId: w,
        databases: [],
        collections: [],
        currentDb: null,
        currentCollection: null,
        describe: null,
        findResult: null,
        countResult: null,
        aggregateResult: null,
        status: "loading",
        error: null,
        findParams: { ...defaultFindParams },
      });
    } else {
      set({ status: "loading", error: null });
    }
    try {
      const databases = (await api.mongoDatabases(w)) ?? [];
      set({ databases, status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Failed to fetch databases" });
    }
  },

  fetchCollections: async (w, db) => {
    if (get().workspaceId !== w || get().currentDb !== db) {
      set({
        workspaceId: w,
        collections: [],
        currentDb: db,
        currentCollection: null,
        describe: null,
        findResult: null,
        countResult: null,
        aggregateResult: null,
        status: "loading",
        error: null,
      });
    } else {
      set({ status: "loading", error: null, currentDb: db });
    }
    try {
      const collections = (await api.mongoCollections(w, db)) ?? [];
      set({ collections, status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Failed to fetch collections" });
    }
  },

  fetchDescribe: async (w, db, collection) => {
    set({ status: "loading", error: null, currentDb: db, currentCollection: collection });
    try {
      const d = await api.mongoDescribe(w, db, collection);
      set({ describe: d, status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Failed to describe collection" });
    }
  },

  setFindParam: (patch) => set({ findParams: { ...get().findParams, ...patch } }),

  runFind: async (w, db, collection) => {
    const p = get().findParams;
    let filter: Record<string, unknown> = {};
    let projection: Record<string, unknown> | undefined;
    let sort: Record<string, 1 | -1> | undefined;
    try { filter = p.filter ? JSON.parse(p.filter) : {}; } catch { /* keep {} */ }
    if (p.projection) { try { projection = JSON.parse(p.projection); } catch { /* ignore */ } }
    if (p.sort) { try { sort = JSON.parse(p.sort); } catch { /* ignore */ } }
    set({ status: "loading", error: null });
    try {
      const res = await api.mongoFind({ workspace: w, db, collection, filter, projection, sort, limit: p.limit, skip: p.skip });
      set({ findResult: res, status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Find failed" });
    }
  },

  fetchCount: async (w, db, collection) => {
    try {
      const p = get().findParams;
      let filter: Record<string, unknown> = {};
      try { filter = p.filter ? JSON.parse(p.filter) : {}; } catch { /* keep {} */ }
      const res = await api.mongoCount({ workspace: w, db, collection, filter });
      set({ countResult: res.count });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : "Count failed" });
    }
  },

  runAggregate: async (w, db, collection, pipeline) => {
    set({ status: "loading", error: null });
    try {
      const res = await api.mongoAggregate({ workspace: w, db, collection, pipeline });
      set({ aggregateResult: res, status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Aggregate failed" });
    }
  },

  write: async (w, op, db, collection, body) => {
    set({ status: "loading", error: null });
    try {
      await api.mongoWrite({ workspace: w, op, db, collection, ...body });
      set({ status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Write failed" });
    }
  },

  clear: () => set({
    workspaceId: null, databases: [], collections: [], currentDb: null, currentCollection: null,
    describe: null, findResult: null, countResult: null, aggregateResult: null, status: "idle", error: null, findParams: { ...defaultFindParams },
  }),
}));
