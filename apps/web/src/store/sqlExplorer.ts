import { create } from "zustand";
import { api } from "../lib/api";
import type {
  AsyncStatus,
  SchemaRow,
  TableRow,
  DescribeTable,
  PageQuery,
  PageResult,
  QueryResult,
  ExplainResult,
} from "@querydeck/types";

// Per-operation state so concurrent ops never clobber one shared status.
type ListOp<T> = { status: AsyncStatus; error: string | null; items: T[] };
type ItemOp<T> = { status: AsyncStatus; error: string | null; item: T | null };

type SqlExplorerState = {
  workspaceId: string | null;
  schemas: ListOp<SchemaRow>;
  tablesBySchema: Record<string, ListOp<TableRow>>;
  currentSchema: string | null;
  currentTable: string | null;
  describe: ItemOp<DescribeTable>;
  data: { status: AsyncStatus; error: string | null; page: PageResult | null; params: PageQuery };
  query: { status: AsyncStatus; error: string | null; result: QueryResult | ExplainResult | null };
  setWorkspace: (id: string | null) => void;
  fetchSchemas: (w: string) => Promise<void>;
  fetchTablesFor: (w: string, schema: string) => Promise<void>;
  fetchDescribe: (w: string, schema: string, table: string) => Promise<void>;
  fetchData: (w: string, schema: string, table: string) => Promise<void>;
  setPageParam: (patch: Partial<PageQuery>) => void;
  patchRow: (index: number, patch: Record<string, unknown>) => void;
  abortData: () => void;
  runQuery: (w: string, sql: string, explain?: boolean) => Promise<void>;
  clear: () => void;
};

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

// ONE initial-state factory — every reset path goes through here.
const initialState = () => ({
  workspaceId: null as string | null,
  schemas: { status: "idle", error: null, items: [] } as ListOp<SchemaRow>,
  tablesBySchema: {} as Record<string, ListOp<TableRow>>,
  currentSchema: null as string | null,
  currentTable: null as string | null,
  describe: { status: "idle", error: null, item: null } as ItemOp<DescribeTable>,
  data: {
    status: "idle",
    error: null,
    page: null,
    params: { page: 1, pageSize: 100, sortDir: "asc" } as PageQuery,
  } as SqlExplorerState["data"],
  query: { status: "idle", error: null, result: null } as SqlExplorerState["query"],
});

// Request-sequence guard + abort for the paginated data view: only the latest
// fetchData response may land, and switching tables/workspaces aborts the old one.
let dataSeq = 0;
let dataAbort: AbortController | null = null;

function abortInFlightData() {
  dataSeq++;
  dataAbort?.abort();
  dataAbort = null;
}

export const useSqlExplorerStore = create<SqlExplorerState>((set, get) => ({
  ...initialState(),

  setWorkspace: (id) => {
    if (get().workspaceId === id) return;
    abortInFlightData();
    set({ ...initialState(), workspaceId: id });
  },

  fetchSchemas: async (w) => {
    if (get().workspaceId !== w) {
      abortInFlightData();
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
      abortInFlightData();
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

  abortData: () => abortInFlightData(),

  fetchData: async (w, schema, table) => {
    const seq = ++dataSeq;
    dataAbort?.abort();
    const ctrl = new AbortController();
    dataAbort = ctrl;
    const params = get().data.params;
    set({ currentSchema: schema, currentTable: table, data: { ...get().data, status: "loading", error: null } });
    try {
      const page = await api.data(w, schema, table, params, ctrl.signal);
      if (seq !== dataSeq) return; // stale response — a newer request owns the view
      set({ data: { status: "success", error: null, page, params } });
    } catch (err) {
      if (seq !== dataSeq || ctrl.signal.aborted) return;
      set({ data: { ...get().data, status: "error", error: errorMessage(err, "Failed to fetch data") } });
    }
  },

  runQuery: async (w, sql, explain) => {
    set({ query: { status: "loading", error: null, result: null } });
    try {
      const result = explain
        ? await api.query({ workspace: w, sql, explain: true })
        : await api.query({ workspace: w, sql });
      set({ query: { status: "success", error: null, result } });
    } catch (err) {
      set({ query: { status: "error", error: errorMessage(err, "Query failed"), result: null } });
    }
  },

  clear: () => {
    abortInFlightData();
    set(initialState());
  },
}));
