import { create } from "zustand";
import { api } from "../lib/api";
import { setAtPath } from "../lib/valueUtils";
import type {
  AsyncStatus,
  DatabaseRow,
  CollectionRow,
  DescribeCollection,
  FindResponse,
  AggregateResponse,
  CountResponse,
  WriteResult,
  MongoWriteOp,
  MongoSortDir,
} from "@querydeck/types";

// Per-operation state so concurrent ops never clobber one shared status.
type ListOp<T> = { status: AsyncStatus; error: string | null; items: T[] };
type ItemOp<T> = { status: AsyncStatus; error: string | null; item: T | null };
type ResultOp<T> = { status: AsyncStatus; error: string | null; result: T | null };

export type FindParams = { filter: string; projection: string; sort: string; limit: number; skip: number };

export type MongoBrowserState = {
  workspaceId: string | null;
  currentDb: string | null;
  currentCollection: string | null;
  databases: ListOp<DatabaseRow>;
  collectionsByDb: Record<string, ListOp<CollectionRow>>;
  describe: ItemOp<DescribeCollection>;
  find: ResultOp<FindResponse>;
  count: ResultOp<CountResponse>;
  aggregate: ResultOp<AggregateResponse>;
  writeOp: ResultOp<WriteResult>;
  findParams: FindParams;
  setWorkspace: (id: string | null) => void;
  fetchDatabases: (w: string) => Promise<void>;
  fetchCollections: (w: string, db: string) => Promise<void>;
  fetchDescribe: (w: string, db: string, collection: string) => Promise<void>;
  runFind: (w: string, db: string, collection: string) => Promise<void>;
  fetchCount: (w: string, db: string, collection: string) => Promise<void>;
  runAggregate: (w: string, db: string, collection: string, pipeline: Record<string, unknown>[]) => Promise<void>;
  setFindParam: (patch: Partial<FindParams>) => void;
  patchDocument: (index: number, path: string, value: unknown) => void;
  abortFind: () => void;
  write: (
    w: string,
    op: MongoWriteOp,
    db: string,
    collection: string,
    body: { filter?: Record<string, unknown>; document?: unknown; update?: unknown },
  ) => Promise<WriteResult>;
  clear: () => void;
};

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

const defaultFindParams = (): FindParams => ({ filter: "{}", projection: "", sort: "", limit: 100, skip: 0 });

// ONE initial-state factory — every reset path goes through here.
const initialState = () => ({
  workspaceId: null as string | null,
  currentDb: null as string | null,
  currentCollection: null as string | null,
  databases: { status: "idle", error: null, items: [] } as ListOp<DatabaseRow>,
  collectionsByDb: {} as Record<string, ListOp<CollectionRow>>,
  describe: { status: "idle", error: null, item: null } as ItemOp<DescribeCollection>,
  find: { status: "idle", error: null, result: null } as ResultOp<FindResponse>,
  count: { status: "idle", error: null, result: null } as ResultOp<CountResponse>,
  aggregate: { status: "idle", error: null, result: null } as ResultOp<AggregateResponse>,
  writeOp: { status: "idle", error: null, result: null } as ResultOp<WriteResult>,
  findParams: defaultFindParams(),
});

// Request-sequence guard + abort for runFind: only the latest response may land.
let findSeq = 0;
let findAbort: AbortController | null = null;

function abortInFlightFind() {
  findSeq++;
  findAbort?.abort();
  findAbort = null;
}

/** Parse a JSON object param, surfacing errors instead of silently falling back. */
function parseObjectParam(
  text: string,
  label: string,
): { ok: true; value: Record<string, unknown> | undefined } | { ok: false; error: string } {
  if (!text.trim()) return { ok: true, value: undefined };
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return { ok: false, error: `Invalid ${label} JSON: expected an object` };
    }
    return { ok: true, value: value as Record<string, unknown> };
  } catch (err) {
    return { ok: false, error: `Invalid ${label} JSON: ${errorMessage(err, "parse failed")}` };
  }
}

export const useMongoBrowserStore = create<MongoBrowserState>((set, get) => ({
  ...initialState(),

  setWorkspace: (id) => {
    if (get().workspaceId === id) return;
    abortInFlightFind();
    set({ ...initialState(), workspaceId: id });
  },

  fetchDatabases: async (w) => {
    if (get().workspaceId !== w) {
      abortInFlightFind();
      set({ ...initialState(), workspaceId: w });
    }
    set({ databases: { status: "loading", error: null, items: get().databases.items } });
    try {
      const items = (await api.mongoDatabases(w)) ?? [];
      if (get().workspaceId !== w) return;
      set({ databases: { status: "success", error: null, items } });
    } catch (err) {
      if (get().workspaceId !== w) return;
      set({ databases: { status: "error", error: errorMessage(err, "Failed to fetch databases"), items: [] } });
    }
  },

  fetchCollections: async (w, db) => {
    if (get().workspaceId !== w) {
      abortInFlightFind();
      set({ ...initialState(), workspaceId: w });
    }
    set({ collectionsByDb: { ...get().collectionsByDb, [db]: { status: "loading", error: null, items: [] } } });
    try {
      const items = (await api.mongoCollections(w, db)) ?? [];
      if (get().workspaceId !== w) return;
      set({ collectionsByDb: { ...get().collectionsByDb, [db]: { status: "success", error: null, items } } });
    } catch (err) {
      if (get().workspaceId !== w) return;
      set({
        collectionsByDb: {
          ...get().collectionsByDb,
          [db]: { status: "error", error: errorMessage(err, "Failed to fetch collections"), items: [] },
        },
      });
    }
  },

  fetchDescribe: async (w, db, collection) => {
    set({ currentDb: db, currentCollection: collection, describe: { status: "loading", error: null, item: null } });
    try {
      const item = await api.mongoDescribe(w, db, collection);
      set({ describe: { status: "success", error: null, item } });
    } catch (err) {
      set({ describe: { status: "error", error: errorMessage(err, "Failed to describe collection"), item: null } });
    }
  },

  setFindParam: (patch) => set({ findParams: { ...get().findParams, ...patch } }),

  // Optimistic single-field patch: no find/count refetch, no loading flicker.
  patchDocument: (index, path, value) => {
    const result = get().find.result;
    if (!result || index < 0 || index >= result.documents.length) return;
    const documents = [...result.documents];
    documents[index] = setAtPath(documents[index], path, value);
    set({ find: { ...get().find, result: { ...result, documents } } });
  },

  abortFind: () => abortInFlightFind(),

  runFind: async (w, db, collection) => {
    const p = get().findParams;
    const filter = parseObjectParam(p.filter, "filter");
    if (!filter.ok) {
      set({ find: { status: "error", error: filter.error, result: null } });
      return;
    }
    const projection = parseObjectParam(p.projection, "projection");
    if (!projection.ok) {
      set({ find: { status: "error", error: projection.error, result: null } });
      return;
    }
    const sort = parseObjectParam(p.sort, "sort");
    if (!sort.ok) {
      set({ find: { status: "error", error: sort.error, result: null } });
      return;
    }
    const seq = ++findSeq;
    findAbort?.abort();
    const ctrl = new AbortController();
    findAbort = ctrl;
    set({ currentDb: db, currentCollection: collection, find: { status: "loading", error: null, result: null } });
    try {
      const result = await api.mongoFind(
        {
          workspace: w,
          db,
          collection,
          filter: filter.value ?? {},
          projection: projection.value,
          sort: sort.value as Record<string, MongoSortDir> | undefined,
          limit: p.limit,
          skip: p.skip,
        },
        ctrl.signal,
      );
      if (seq !== findSeq) return; // stale response — a newer request owns the view
      set({ find: { status: "success", error: null, result } });
    } catch (err) {
      if (seq !== findSeq || ctrl.signal.aborted) return;
      set({ find: { status: "error", error: errorMessage(err, "Find failed"), result: null } });
    }
  },

  fetchCount: async (w, db, collection) => {
    const filter = parseObjectParam(get().findParams.filter, "filter");
    if (!filter.ok) {
      set({ count: { status: "error", error: filter.error, result: null } });
      return;
    }
    set({ count: { status: "loading", error: null, result: null } });
    try {
      const result = await api.mongoCount({ workspace: w, db, collection, filter: filter.value ?? {} });
      set({ count: { status: "success", error: null, result } });
    } catch (err) {
      set({ count: { status: "error", error: errorMessage(err, "Count failed"), result: null } });
    }
  },

  runAggregate: async (w, db, collection, pipeline) => {
    set({ aggregate: { status: "loading", error: null, result: null } });
    try {
      const result = await api.mongoAggregate({ workspace: w, db, collection, pipeline });
      set({ aggregate: { status: "success", error: null, result } });
    } catch (err) {
      set({ aggregate: { status: "error", error: errorMessage(err, "Aggregate failed"), result: null } });
    }
  },

  // Write errors are surfaced in writeOp.error AND propagated — callers toast.
  write: async (w, op, db, collection, body) => {
    set({ writeOp: { status: "loading", error: null, result: null } });
    try {
      const result = await api.mongoWrite({ workspace: w, op, db, collection, ...body });
      set({ writeOp: { status: "success", error: null, result } });
      return result;
    } catch (err) {
      const message = errorMessage(err, "Write failed");
      set({ writeOp: { status: "error", error: message, result: null } });
      throw err instanceof Error ? err : new Error(message);
    }
  },

  clear: () => {
    abortInFlightFind();
    set(initialState());
  },
}));
