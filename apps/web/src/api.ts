export interface Workspace { id: string; name: string; engine: string; created_at: string }
export interface LogRow { id: number; ts: string; duration_ms: number | null; actor_type: string; actor_id: string; workspace_id: string | null; operation: string; policy_decision: string; status: string; summary: string | null }

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { headers: { "Content-Type": "application/json" }, ...init });
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error((body as any).error ?? `request failed: ${r.status}`);
  }
  return r.json();
}

export const api = {
  workspaces: () => req<Workspace[]>("/api/workspaces"),
  createWorkspace: (b: { name: string; engine: string; connectionUri: string }) =>
    req<Workspace>("/api/workspaces", { method: "POST", body: JSON.stringify(b) }),
  deleteWorkspace: (id: string) => req<{ deleted: boolean }>(`/api/workspaces/${id}`, { method: "DELETE" }),
  updateWorkspace: (id: string, b: { name?: string; connectionUri?: string }) =>
    req<Workspace>(`/api/workspaces/${id}`, { method: "PUT", body: JSON.stringify(b) }),
  testWorkspace: (id: string, connectionUri?: string) =>
    req<{ ok: boolean; user?: string; version?: string; error?: string }>(`/api/workspaces/${id}/test`, { method: "POST", body: JSON.stringify({ connectionUri }) }),
  schemas: (w: string) => req<{ schema_name: string }[]>(`/api/sql/schemas?workspace=${w}`),
  tables: (w: string, schema?: string) => req<{ table_schema: string; table_name: string; table_type: string }[]>(`/api/sql/tables?workspace=${w}${schema ? `&schema=${schema}` : ""}`),
  describe: (w: string, schema: string, table: string) => req<{ columns: any[]; indexes: any[]; constraints: any[] }>(`/api/sql/describe?workspace=${w}&schema=${schema}&table=${table}`),
  data: (w: string, schema: string, table: string, page = 1, pageSize = 50, sortBy?: string, sortDir = "asc", filterCol?: string, filterVal?: string) => {
    const q = new URLSearchParams({ workspace: w, schema, table, page: String(page), pageSize: String(pageSize), sortDir });
    if (sortBy) q.set("sortBy", sortBy);
    if (filterCol) q.set("filterCol", filterCol);
    if (filterVal) q.set("filterVal", filterVal);
    return req<{ rows: Record<string, unknown>[]; columns: string[]; total: number; page: number; pageSize: number; pageCount: number }>(`/api/sql/data?${q}`);
  },
  query: (b: { workspace: string; sql: string; explain?: boolean }) => req<any>("/api/sql/query", { method: "POST", body: JSON.stringify(b) }),
  log: (limit = 100, actor?: string) => req<{ scope: string; rows: LogRow[] }>(`/api/log?limit=${limit}${actor ? `&actor=${actor}` : ""}`),
  // Mongo (Phase 2)
  mongoDatabases: (w: string) => req<{ name: string; size_on_disk: number }[]>(`/api/mongo/databases?workspace=${w}`),
  mongoCollections: (w: string, dbName: string) => req<{ name: string }[]>(`/api/mongo/collections?workspace=${w}&db=${encodeURIComponent(dbName)}`),
  mongoDescribe: (w: string, dbName: string, collection: string) => req<any>(`/api/mongo/describe?workspace=${w}&db=${encodeURIComponent(dbName)}&collection=${encodeURIComponent(collection)}`),
  mongoFind: (b: { workspace: string; db: string; collection: string; filter?: Record<string, unknown>; projection?: Record<string, unknown>; sort?: Record<string, 1 | -1>; limit?: number; skip?: number }) =>
    req<any>("/api/mongo/find", { method: "POST", body: JSON.stringify(b) }),
  mongoCount: (b: { workspace: string; db: string; collection: string; filter?: Record<string, unknown> }) =>
    req<{ count: number }>("/api/mongo/count", { method: "POST", body: JSON.stringify(b) }),
  mongoAggregate: (b: { workspace: string; db: string; collection: string; pipeline: Record<string, unknown>[] }) =>
    req<any>("/api/mongo/aggregate", { method: "POST", body: JSON.stringify(b) }),
  mongoWrite: (b: { workspace: string; op: "insert" | "update" | "delete"; db: string; collection: string; filter?: Record<string, unknown>; document?: unknown; update?: unknown }) =>
    req<any>("/api/mongo/write", { method: "POST", body: JSON.stringify(b) }),
};

export function exportUrl(workspace: string, schema: string, table: string, format: "csv" | "json") {
  return `/api/sql/export?workspace=${workspace}&schema=${schema}&table=${table}&format=${format}`;
}
