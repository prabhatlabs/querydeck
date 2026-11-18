import { create } from "zustand";
import { api } from "../lib/api";
import type { SchemaRow, TableRow, DescribeTable, PageResult, QueryResult, ExplainResult, SortDir } from "@dbhub/types";

export type SqlExplorerStatus = "idle" | "loading" | "success" | "error";

type SqlExplorerState = {
  workspaceId: string | null;
  schemas: SchemaRow[];
  tables: TableRow[];
  tablesBySchema: Record<string, TableRow[]>;
  currentSchema: string | null;
  currentTable: string | null;
  describe: DescribeTable | null;
  page: PageResult | null;
  queryResult: (QueryResult & ExplainResult) | null;
  status: SqlExplorerStatus;
  error: string | null;
  pageParams: { page: number; pageSize: number; sortBy?: string; sortDir: SortDir; filterCol?: string; filterVal?: string };
  setWorkspace: (id: string | null) => void;
  fetchSchemas: (w: string) => Promise<void>;
  fetchTables: (w: string, schema?: string) => Promise<void>;
  fetchTablesFor: (w: string, schema: string) => Promise<void>;
  fetchDescribe: (w: string, schema: string, table: string) => Promise<void>;
  fetchData: (w: string, schema: string, table: string) => Promise<void>;
  setPageParam: (patch: Partial<SqlExplorerState["pageParams"]>) => void;
  runQuery: (w: string, sql: string, explain?: boolean) => Promise<void>;
  clear: () => void;
};

const defaultPageParams = { page: 1, pageSize: 100, sortDir: "asc" as SortDir };

export const useSqlExplorerStore = create<SqlExplorerState>((set, get) => ({
  workspaceId: null,
  schemas: [],
  tables: [],
  tablesBySchema: {},
  currentSchema: null,
  currentTable: null,
  describe: null,
  page: null,
  queryResult: null,
  status: "idle",
  error: null,
  pageParams: { ...defaultPageParams },

  setWorkspace: (id) => {
    if (get().workspaceId === id) return;
    set({
      workspaceId: id,
      schemas: [],
      tables: [],
      tablesBySchema: {},
      currentSchema: null,
      currentTable: null,
      describe: null,
      page: null,
      queryResult: null,
      status: "idle",
      error: null,
      pageParams: { ...defaultPageParams },
    });
  },

  fetchSchemas: async (w) => {
    if (get().workspaceId !== w) {
      set({
        workspaceId: w,
        schemas: [],
        tables: [],
        tablesBySchema: {},
        currentSchema: null,
        currentTable: null,
        describe: null,
        page: null,
        queryResult: null,
        status: "loading",
        error: null,
        pageParams: { ...defaultPageParams },
      });
    } else {
      set({ status: "loading", error: null });
    }
    try {
      const schemas = (await api.schemas(w)) ?? [];
      set({ schemas, status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Failed to fetch schemas" });
    }
  },

  fetchTables: async (w, schema) => {
    if (get().workspaceId !== w) {
      set({
        workspaceId: w,
        schemas: [],
        tables: [],
        tablesBySchema: {},
        currentSchema: schema ?? null,
        currentTable: null,
        describe: null,
        page: null,
        queryResult: null,
        status: "loading",
        error: null,
        pageParams: { ...defaultPageParams },
      });
    } else {
      set({ status: "loading", error: null, currentSchema: schema ?? null });
    }
    try {
      const tables = (await api.tables(w, schema)) ?? [];
      set({ tables, status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Failed to fetch tables" });
    }
  },

  fetchTablesFor: async (w, schema) => {
    if (get().workspaceId !== w) {
      set({
        workspaceId: w,
        schemas: [],
        tables: [],
        tablesBySchema: {},
        currentSchema: null,
        currentTable: null,
        describe: null,
        page: null,
        queryResult: null,
        status: "idle",
        error: null,
        pageParams: { ...defaultPageParams },
      });
    }
    try {
      const tables = (await api.tables(w, schema)) ?? [];
      set({ tablesBySchema: { ...get().tablesBySchema, [schema]: tables } });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : "Failed to fetch tables" });
    }
  },

  fetchDescribe: async (w, schema, table) => {
    set({ status: "loading", error: null, currentSchema: schema, currentTable: table });
    try {
      const d = await api.describe(w, schema, table);
      set({ describe: d, status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Failed to describe table" });
    }
  },

  setPageParam: (patch) => set({ pageParams: { ...get().pageParams, ...patch } }),

  fetchData: async (w, schema, table) => {
    const p = get().pageParams;
    set({ status: "loading", error: null, currentSchema: schema, currentTable: table });
    try {
      const page = await api.data(w, schema, table, p.page, p.pageSize, p.sortBy, p.sortDir, p.filterCol, p.filterVal);
      set({ page, status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Failed to fetch data" });
    }
  },

  runQuery: async (w, sql, explain) => {
    set({ status: "loading", error: null });
    try {
      const res = await api.query({ workspace: w, sql, explain });
      set({ queryResult: res, status: "success" });
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Query failed" });
    }
  },

  clear: () => set({
    workspaceId: null, schemas: [], tables: [], tablesBySchema: {}, currentSchema: null, currentTable: null,
    describe: null, page: null, queryResult: null, status: "idle", error: null, pageParams: { ...defaultPageParams },
  }),
}));
