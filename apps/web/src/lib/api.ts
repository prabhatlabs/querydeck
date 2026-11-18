import type {
  WorkspacePublic, WorkspaceDetail, SslMode, Engine,
  LogListResponse, SchemaRow, TableRow, DescribeTable, PageResult, QueryResult, ExplainResult,
  WorkspaceTestResult, DatabaseRow, CollectionRow, DescribeCollection, FindResponse,
  MongoWriteOp, SortDir, ViewMode,
  AgentPublic, CreateAgentResponse, EffectivePermissions, AgentPolicy,
  EncryptionStatus, RotateEncryptionResponse,
} from "@dbhub/types";

export type { WorkspacePublic as Workspace, LogListResponse, LogRow } from "@dbhub/types";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { headers: { "Content-Type": "application/json" }, credentials: "include", ...init });
  if (!r.ok) {
    const body = await r.json().catch(() => ({} as any));
    throw new Error((body as any).message ?? (body as any).error ?? `request failed: ${r.status}`);
  }
  return r.json();
}

export const api = {
  // workspaces
  workspaces: () => req<WorkspacePublic[]>("/api/workspaces"),
  workspace: (id: string) => req<WorkspaceDetail>("/api/workspaces/" + id),
  createWorkspace: (b: { name: string; engine: Engine; connectionUri: string; ssl?: SslMode }) =>
    req<WorkspacePublic>("/api/workspaces", { method: "POST", body: JSON.stringify(b) }),
  updateWorkspace: (id: string, b: { name?: string; connectionUri?: string; ssl?: SslMode }) =>
    req<WorkspacePublic>(`/api/workspaces/${id}`, { method: "PUT", body: JSON.stringify(b) }),
  deleteWorkspace: (id: string) => req<{ deleted: boolean }>(`/api/workspaces/${id}`, { method: "DELETE" }),
  testWorkspace: (id: string, connectionUri?: string, ssl?: SslMode) =>
    req<WorkspaceTestResult>(`/api/workspaces/${id}/test`, { method: "POST", body: JSON.stringify({ connectionUri, ssl }) }),
  pingWorkspace: (id: string) =>
    req<WorkspaceTestResult>(`/api/workspaces/${id}/ping`, { method: "POST", body: JSON.stringify({}) }),

  // sql
  schemas: (w: string) => req<SchemaRow[]>(`/api/sql/schemas?workspace=${w}`),
  tables: (w: string, schema?: string) => req<TableRow[]>(`/api/sql/tables?workspace=${w}${schema ? `&schema=${schema}` : ""}`),
  describe: (w: string, schema: string, table: string) => req<DescribeTable>(`/api/sql/describe?workspace=${w}&schema=${schema}&table=${table}`),
  data: (w: string, schema: string, table: string, page = 1, pageSize = 50, sortBy?: string, sortDir: SortDir = "asc", filterCol?: string, filterVal?: string) => {
    const q = new URLSearchParams({ workspace: w, schema, table, page: String(page), pageSize: String(pageSize), sortDir });
    if (sortBy) q.set("sortBy", sortBy);
    if (filterCol) q.set("filterCol", filterCol);
    if (filterVal) q.set("filterVal", filterVal);
    return req<PageResult>(`/api/sql/data?${q}`);
  },
  query: (b: { workspace: string; sql: string; explain?: boolean }) => req<QueryResult & ExplainResult>(`/api/sql/query`, { method: "POST", body: JSON.stringify(b) }),

  // log
  log: (limit = 100, actor?: string) => req<LogListResponse>(`/api/log?limit=${limit}${actor ? `&actor=${actor}` : ""}`),

  // mongo
  mongoDatabases: (w: string) => req<DatabaseRow[]>(`/api/mongo/databases?workspace=${w}`),
  mongoCollections: (w: string, dbName: string) => req<CollectionRow[]>(`/api/mongo/collections?workspace=${w}&db=${encodeURIComponent(dbName)}`),
  mongoDescribe: (w: string, dbName: string, collection: string) => req<DescribeCollection>(`/api/mongo/describe?workspace=${w}&db=${encodeURIComponent(dbName)}&collection=${encodeURIComponent(collection)}`),
  mongoFind: (b: { workspace: string; db: string; collection: string; filter?: Record<string, unknown>; projection?: Record<string, unknown>; sort?: Record<string, 1 | -1>; limit?: number; skip?: number }) =>
    req<FindResponse>("/api/mongo/find", { method: "POST", body: JSON.stringify(b) }),
  mongoCount: (b: { workspace: string; db: string; collection: string; filter?: Record<string, unknown> }) =>
    req<{ count: number }>("/api/mongo/count", { method: "POST", body: JSON.stringify(b) }),
  mongoAggregate: (b: { workspace: string; db: string; collection: string; pipeline: Record<string, unknown>[] }) =>
    req<FindResponse>("/api/mongo/aggregate", { method: "POST", body: JSON.stringify(b) }),
  mongoWrite: (b: { workspace: string; op: MongoWriteOp; db: string; collection: string; filter?: Record<string, unknown>; document?: unknown; update?: unknown }) =>
    req<{ ok: boolean }>("/api/mongo/write", { method: "POST", body: JSON.stringify(b) }),

  // settings
  encryptionStatus: () => req<EncryptionStatus>("/api/settings/encryption"),
  rotateEncryption: (passphrase: string) =>
    req<RotateEncryptionResponse>("/api/settings/encryption/rotate", { method: "POST", body: JSON.stringify({ passphrase }) }),

  // agents
  agents: () => req<AgentPublic[]>("/api/agents"),
  createAgent: (b: { name: string; workspaceIds: string[] }) => req<CreateAgentResponse>("/api/agents", { method: "POST", body: JSON.stringify(b) }),
  revokeAgent: (id: string) => req<{ revoked: boolean }>(`/api/agents/${id}/revoke`, { method: "POST" }),
  setAgentBinding: (id: string, workspaceIds: string[]) => req<AgentPublic>(`/api/agents/${id}/binding`, { method: "PUT", body: JSON.stringify({ workspaceIds }) }),
  agentPermissions: (id: string) => req<EffectivePermissions>(`/api/agents/${id}/permissions`),
  agentPolicies: (id: string) => req<{ workspaceId: string; policy: AgentPolicy | null }[]>(`/api/agents/${id}/policies`),
  setAgentPolicy: (id: string, workspaceId: string, policy: AgentPolicy) => req<{ ok: boolean }>(`/api/agents/${id}/policies/${workspaceId}`, { method: "PUT", body: JSON.stringify(policy) }),
};

export function exportUrl(workspace: string, schema: string, table: string, format: "csv" | "json") {
  return `/api/sql/export?workspace=${workspace}&schema=${schema}&table=${table}&format=${format}`;
}

export function exportMongoUrl(workspace: string, db: string, collection: string, format: "csv" | "json") {
  return `/api/mongo/export?workspace=${encodeURIComponent(workspace)}&db=${encodeURIComponent(db)}&collection=${encodeURIComponent(collection)}&format=${format}`;
}
