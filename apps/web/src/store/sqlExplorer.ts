import { create } from "zustand";
import { api, ApiError } from "../lib/api";
import { createLatestRequest } from "../lib/latestRequest";
import { errorMessage } from "../lib/valueUtils";
import type {
  AsyncStatus,
  SchemaRow,
  TableRow,
  DescribeTable,
  PageQuery,
  PageResult,
  QueryResult,
  ExplainResult,
  SqlSchemaObjects,
} from "@querydeck/types";
import type { ItemOp, ListOp } from "./asyncState";

type SqlExplorerState = {
  workspaceId: string | null;
  schemas: ListOp<SchemaRow>;
  tablesBySchema: Record<string, ListOp<TableRow>>;
  objectsBySchema: Record<string, ItemOp<SqlSchemaObjects>>;
  currentSchema: string | null;
  currentTable: string | null;
  describe: ItemOp<DescribeTable>;
  data: { status: AsyncStatus; error: string | null; page: PageResult | null; params: PageQuery };
  query: {
    status: AsyncStatus;
    error: string | null;
    result: QueryResult | ExplainResult | null;
    resuming: boolean;
    resumeError: string | null;
    /** Id of the in-flight statement, used by cancelQuery; null when idle. */
    requestId: string | null;
  };
  setWorkspace: (id: string | null) => void;
  fetchSchemas: (w: string) => Promise<void>;
  fetchTablesFor: (w: string, schema: string) => Promise<void>;
  fetchObjectsFor: (w: string, schema: string) => Promise<void>;
  fetchDescribe: (w: string, schema: string, table: string) => Promise<void>;
  fetchData: (w: string, schema: string, table: string) => Promise<void>;
  setPageParam: (patch: Partial<PageQuery>) => void;
  patchRow: (index: number, patch: Record<string, unknown>) => void;
  abortData: () => void;
  runQuery: (w: string, sql: string, explain?: boolean) => Promise<void>;
  /** Run the whole script in one server-side transaction (all-or-nothing). */
  runTransaction: (w: string, sql: string) => Promise<void>;
  /** Best-effort cancel of the running statement. */
  cancelQuery: () => Promise<void>;
  resumeQuery: (w: string, queryId: string, offset: number, limit?: number) => Promise<void>;
  clear: () => void;
};

// ONE initial-state factory — every reset path goes through here.
const initialState = () => ({
  workspaceId: null as string | null,
  schemas: { status: "idle", error: null, items: [] } as ListOp<SchemaRow>,
  tablesBySchema: {} as Record<string, ListOp<TableRow>>,
  objectsBySchema: {} as Record<string, ItemOp<SqlSchemaObjects>>,
  currentSchema: null as string | null,
  currentTable: null as string | null,
  describe: { status: "idle", error: null, item: null } as ItemOp<DescribeTable>,
  data: {
    status: "idle",
    error: null,
    page: null,
    params: { page: 1, pageSize: 100, sortDir: "asc" } as PageQuery,
  } as SqlExplorerState["data"],
  query: {
    status: "idle",
    error: null,
    result: null,
    resuming: false,
    resumeError: null,
    requestId: null,
  } as SqlExplorerState["query"],
});

// Only the latest fetchData response may land; switching tables/workspaces aborts the old one.
const dataRequest = createLatestRequest();

// Shared loading/error transitions for the query result slot.
async function trackQuery(
  set: (partial: Partial<SqlExplorerState>) => void,
  request: (requestId: string) => Promise<QueryResult | ExplainResult>,
): Promise<void> {
  // The request id round-trips to the server so Cancel can find the statement.
  const requestId = crypto.randomUUID();
  set({
    query: { status: "loading", error: null, result: null, resuming: false, resumeError: null, requestId },
  });
  try {
    const result = await request(requestId);
    set({
      query: { status: "success", error: null, result, resuming: false, resumeError: null, requestId: null },
    });
  } catch (err) {
    const canceled = err instanceof ApiError && err.code === "QUERY_CANCELED";
    set({
      query: {
        status: "error",
        error: canceled ? "Query canceled." : errorMessage(err, "Query failed"),
        result: null,
        resuming: false,
        resumeError: null,
        requestId: null,
      },
    });
  }
}

export const useSqlExplorerStore = create<SqlExplorerState>((set, get) => ({
  ...initialState(),

  setWorkspace: (id) => {
    if (get().workspaceId === id) return;
    dataRequest.abort();
    set({ ...initialState(), workspaceId: id });
  },

  fetchSchemas: async (w) => {
    if (get().workspaceId !== w) {
      dataRequest.abort();
      set({ ...initialState(), workspaceId: w });
    }
    set({ schemas: { status: "loading", error: null, items: get().schemas.items } });
    try {
      const items = (await api.schemas(w)) ?? [];
      if (get().workspaceId !== w) return;
      set({ schemas: { status: "success", error: null, items } });
    } catch (err) {
      if (get().workspaceId !== w) return;
      set({ schemas: { status: "error", error: errorMessage(err, "Failed to fetch schemas"), items: [] } });
    }
  },

  fetchTablesFor: async (w, schema) => {
    if (get().workspaceId !== w) {
      dataRequest.abort();
      set({ ...initialState(), workspaceId: w });
    }
    set({ tablesBySchema: { ...get().tablesBySchema, [schema]: { status: "loading", error: null, items: [] } } });
    try {
      const items = (await api.tables(w, schema)) ?? [];
      if (get().workspaceId !== w) return;
      set({ tablesBySchema: { ...get().tablesBySchema, [schema]: { status: "success", error: null, items } } });
    } catch (err) {
      if (get().workspaceId !== w) return;
      set({
        tablesBySchema: {
          ...get().tablesBySchema,
          [schema]: { status: "error", error: errorMessage(err, "Failed to fetch tables"), items: [] },
        },
      });
    }
  },

  fetchObjectsFor: async (w, schema) => {
    if (get().workspaceId !== w) {
      dataRequest.abort();
      set({ ...initialState(), workspaceId: w });
    }
    set({
      objectsBySchema: {
        ...get().objectsBySchema,
        [schema]: { status: "loading", error: null, item: get().objectsBySchema[schema]?.item ?? null },
      },
    });
    try {
      const item = await api.sqlObjects(w, schema);
      if (get().workspaceId !== w) return;
      set({ objectsBySchema: { ...get().objectsBySchema, [schema]: { status: "success", error: null, item } } });
    } catch (err) {
      if (get().workspaceId !== w) return;
      set({
        objectsBySchema: {
          ...get().objectsBySchema,
          [schema]: { status: "error", error: errorMessage(err, "Failed to fetch objects"), item: null },
        },
      });
    }
  },

  fetchDescribe: async (w, schema, table) => {
    set({ currentSchema: schema, currentTable: table, describe: { status: "loading", error: null, item: null } });
    try {
      const item = await api.describe(w, schema, table);
      set({ describe: { status: "success", error: null, item } });
    } catch (err) {
      set({ describe: { status: "error", error: errorMessage(err, "Failed to describe table"), item: null } });
    }
  },

  setPageParam: (patch) => set({ data: { ...get().data, params: { ...get().data.params, ...patch } } }),

  // Optimistic single-row patch: no request, no loading flicker. Totals and
  // params stay as-is; displayRows is derived from rows so sorting stays valid.
  patchRow: (index, patch) => {
    const page = get().data.page;
    if (!page || index < 0 || index >= page.rows.length) return;
    const rows = [...page.rows];
    rows[index] = { ...rows[index], ...patch };
    set({ data: { ...get().data, page: { ...page, rows } } });
  },

  abortData: () => dataRequest.abort(),

  fetchData: async (w, schema, table) => {
    const req = dataRequest.next();
    const params = get().data.params;
    set({ currentSchema: schema, currentTable: table, data: { ...get().data, status: "loading", error: null } });
    try {
      const page = await api.data(w, schema, table, params, req.signal);
      if (!dataRequest.isCurrent(req.id)) return; // stale response — a newer request owns the view
      set({ data: { status: "success", error: null, page, params } });
    } catch (err) {
      if (!dataRequest.isCurrent(req.id) || req.signal.aborted) return;
      set({ data: { ...get().data, status: "error", error: errorMessage(err, "Failed to fetch data") } });
    }
  },

  runQuery: async (w, sql, explain) => {
    await trackQuery(set, (requestId) =>
      explain
        ? api.query({ workspace: w, sql, explain: true, requestId })
        : api.query({ workspace: w, sql, requestId }),
    );
  },

  runTransaction: async (w, sql) => {
    await trackQuery(set, (requestId) => api.sqlTransaction({ workspace: w, sql, requestId }));
  },

  cancelQuery: async () => {
    const requestId = get().query.requestId;
    if (!requestId) return;
    try {
      await api.sqlCancel(requestId);
    } catch {
      // Best effort: the statement may already have finished.
    }
  },

  // Fetch the next page of a truncated result from the server-side spool. The
  // query is NOT re-run; rows append to the current result in place.
  resumeQuery: async (w, queryId, offset, limit) => {
    const current = get().query.result;
    if (!current || !("writes" in current)) return;
    set({ query: { ...get().query, resuming: true, resumeError: null } });
    try {
      const page = await api.sqlResume({ workspace: w, queryId, offset, limit });
      const result = get().query.result;
      if (!result || !("writes" in result)) return;
      set({
        query: {
          ...get().query,
          resuming: false,
          resumeError: null,
          result: {
            ...result,
            rows: [...result.rows, ...page.rows],
            next_offset: page.next_offset,
            truncated: page.next_offset !== null,
          },
        },
      });
    } catch (err) {
      set({ query: { ...get().query, resuming: false, resumeError: errorMessage(err, "Resume failed") } });
    }
  },

  clear: () => {
    dataRequest.abort();
    set(initialState());
  },
}));
