// Single API client for the web app. Every request carries the session cookie,
// JSON headers, and unified error parsing: the server always answers errors with
// { error: code, message, issues? } and a proper HTTP status (see backend contract).
import type {
  WorkspacePublic,
  WorkspaceDetail,
  WorkspaceConnectionSecret,
  WorkspaceTestResult,
  CreateWorkspaceInput,
  UpdateWorkspaceInput,
  SslMode,
  TlsInput,
  Engine,
  LogListResponse,
  LogQuery,
  LogPurgeRequest,
  LogPurgeResponse,
  LogRetention,
  LogRetentionResponse,
  SchemaRow,
  TableRow,
  DescribeTable,
  SqlTableDdl,
  EditColumnInput,
  CreateTableInput,
  DropTableInput,
  CreateSchemaInput,
  DropSchemaInput,
  CreateViewInput,
  AddForeignKeyInput,
  DropConstraintInput,
  AddConstraintInput,
  SqlObjectDefinition,
  SqlObjectKind,
  SqlCompletionResponse,
  SqlSchemaObjects,
  PageQuery,
  TableFilter,
  PageResult,
  QueryResult,
  ExplainResult,
  SqlResumeInput,
  SqlResumeResponse,
  SqlClassifyResponse,
  SavedQueryDefinition,
  SavedQueryPublic,
  CancelQueryResponse,
  SortDir,
  DatabaseRow,
  CollectionRow,
  CreateCollectionInput,
  DropCollectionInput,
  DescribeCollection,
  FindInput,
  FindResponse,
  AggregateInput,
  AggregateResponse,
  CountResponse,
  MongoDistinctInput,
  MongoDistinctResponse,
  MongoExplainInput,
  MongoExplainResponse,
  MongoHistoryEntry,
  MongoIndexKey,
  MongoWriteOp,
  SqlWriteOp,
  WriteResult,
  AgentPublic,
  CreateAgentInput,
  CreateAgentResponse,
  AgentTokenResponse,
  EffectivePermissions,
  AgentPolicy,
  AuthStatus,
  LoginResponse,
  MeResponse,
  ChangePasswordInput,
  EncryptionStatus,
  RotateEncryptionResponse,
  HealthResponse,
  UiPreferences,
  ExportFormat,
  ElevationGrantPublic,
  SavedViewPublic,
  SavedViewDefinition,
  SavedViewParam,
  SchemaLayout,
  SchemaNodePositions,
  SchemaViewport,
  SimulationInput,
  SimulationResult,
  SqlImportInput,
  MongoImportInput,
  ImportResult,
} from "@querydeck/types";

export type { WorkspacePublic as Workspace, LogListResponse, LogQuery, LogRow } from "@querydeck/types";

/** One zod-style validation issue as returned by the server (structural subset — no zod dep here). */
export interface ApiIssue {
  code?: string;
  path?: (string | number)[];
  message: string;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly issues?: ApiIssue[];

  constructor(message: string, code: string, status: number, issues?: ApiIssue[]) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.issues = issues;
  }
}

async function request<T>(path: string, init: RequestInit | undefined, headers: Record<string, string>): Promise<T> {
  const r = await fetch(path, { credentials: "include", ...init, headers });
  if (!r.ok) {
    const body = (await r.json().catch(() => null)) as { error?: string; message?: string; issues?: ApiIssue[] } | null;
    throw new ApiError(
      body?.message ?? body?.error ?? `Request failed: ${r.status}`,
      body?.error ?? "http_error",
      r.status,
      body?.issues,
    );
  }
  return r.json() as Promise<T>;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  return request<T>(path, init, { "Content-Type": "application/json", ...(init?.headers as Record<string, string>) });
}

/** Raw text request body for CSV/JSON import payloads. */
async function postText<T>(path: string, text: string): Promise<T> {
  return request<T>(path, { method: "POST", body: text }, { "Content-Type": "text/plain; charset=utf-8" });
}

/** POST /api/sql/query — explain:true returns an ExplainResult, otherwise a QueryResult. */
type SqlQueryBody = { workspace: string; sql: string; requestId?: string };
function sqlQuery(b: SqlQueryBody & { explain: true }): Promise<ExplainResult>;
function sqlQuery(b: SqlQueryBody & { explain?: false }): Promise<QueryResult>;
function sqlQuery(b: SqlQueryBody & { explain?: boolean }): Promise<QueryResult | ExplainResult>;
function sqlQuery(b: SqlQueryBody & { explain?: boolean }): Promise<QueryResult | ExplainResult> {
  return req<QueryResult | ExplainResult>("/api/sql/query", { method: "POST", body: JSON.stringify(b) });
}

function qs<T extends object>(params: T): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params) as [string, unknown][]) {
    if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  }
  return q.toString();
}

export type RoleScriptMode = "read" | "write";

export const api = {
  // health
  health: () => req<HealthResponse>("/health"),

  // auth
  authStatus: () => req<AuthStatus>("/api/auth/status"),
  me: () => req<MeResponse>("/api/auth/me"),
  login: (password: string) =>
    req<LoginResponse>("/api/auth/login", { method: "POST", body: JSON.stringify({ password }) }),
  logout: () => req<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  changePassword: (b: ChangePasswordInput) =>
    req<{ ok: boolean; mustChange: boolean }>("/api/auth/change-password", { method: "POST", body: JSON.stringify(b) }),

  // workspaces
  workspaces: () => req<WorkspacePublic[]>("/api/workspaces"),
  workspace: (id: string) => req<WorkspaceDetail>(`/api/workspaces/${encodeURIComponent(id)}`),
  workspaceConnection: (id: string) =>
    req<WorkspaceConnectionSecret>(`/api/workspaces/${encodeURIComponent(id)}/connection`),
  createWorkspace: (b: CreateWorkspaceInput) =>
    req<WorkspacePublic>("/api/workspaces", { method: "POST", body: JSON.stringify(b) }),
  updateWorkspace: (id: string, b: UpdateWorkspaceInput) =>
    req<WorkspacePublic>(`/api/workspaces/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(b) }),
  deleteWorkspace: (id: string) =>
    req<{ deleted: boolean }>(`/api/workspaces/${encodeURIComponent(id)}`, { method: "DELETE" }),
  duplicateWorkspace: (id: string, name?: string) =>
    req<WorkspacePublic>(`/api/workspaces/${encodeURIComponent(id)}/duplicate`, {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  testWorkspace: (id: string, connectionUri?: string, ssl?: SslMode, tls?: TlsInput) =>
    req<WorkspaceTestResult>(`/api/workspaces/${encodeURIComponent(id)}/test`, {
      method: "POST",
      body: JSON.stringify({ connectionUri, ssl, tls }),
    }),
  testNewWorkspace: (b: { engine: Engine; connectionUri: string; ssl?: SslMode; tls?: TlsInput }) =>
    req<WorkspaceTestResult>("/api/workspaces/test", { method: "POST", body: JSON.stringify(b) }),
  pingWorkspace: (id: string) =>
    req<WorkspaceTestResult>(`/api/workspaces/${encodeURIComponent(id)}/ping`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  // sql
  schemas: (w: string) => req<SchemaRow[]>(`/api/sql/schemas?${qs({ workspace: w })}`),
  tables: (w: string, schema?: string) => req<TableRow[]>(`/api/sql/tables?${qs({ workspace: w, schema })}`),
  describe: (w: string, schema: string, table: string) =>
    req<DescribeTable>(`/api/sql/describe?${qs({ workspace: w, schema, table })}`),
  sqlDdl: (w: string, schema: string, table: string) =>
    req<SqlTableDdl>(`/api/sql/ddl?${qs({ workspace: w, schema, table })}`),
  data: (w: string, schema: string, table: string, p: PageQuery = {}, signal?: AbortSignal) => {
    const q = qs({
      workspace: w,
      schema,
      table,
      page: p.page ?? 1,
      pageSize: p.pageSize ?? 100,
      sortDir: p.sortDir ?? ("asc" as SortDir),
      sortBy: p.sortBy,
      filters: p.filters && p.filters.length > 0 ? JSON.stringify(p.filters) : undefined,
      filterCol: p.filterCol,
      filterVal: p.filterVal,
    });
    return req<PageResult>(`/api/sql/data?${q}`, { signal });
  },
  query: sqlQuery,
  sqlClassify: (b: { sql: string }) =>
    req<SqlClassifyResponse>("/api/sql/classify", { method: "POST", body: JSON.stringify(b) }),
  sqlResume: (b: SqlResumeInput) =>
    req<SqlResumeResponse>("/api/sql/resume", { method: "POST", body: JSON.stringify(b) }),
  sqlCancel: (requestId: string) =>
    req<CancelQueryResponse>("/api/sql/cancel", { method: "POST", body: JSON.stringify({ requestId }) }),
  sqlRoleScript: (workspace: string, mode: RoleScriptMode, role: string, schema: string) =>
    req<{ script: string }>(`/api/sql/role-script?${qs({ workspace, mode, role, schema })}`),
  sqlWrite: (b: {
    workspace: string;
    op: SqlWriteOp;
    schema: string;
    table: string;
    record?: Record<string, unknown>;
    set?: Record<string, unknown>;
    where?: Record<string, unknown>;
  }) => req<WriteResult>("/api/sql/write", { method: "POST", body: JSON.stringify(b) }),
  sqlAddColumn: (b: {
    workspace: string;
    schema: string;
    table: string;
    column: string;
    dataType: string;
    nullable?: boolean;
    defaultValue?: string | null;
  }) => req<WriteResult>("/api/sql/add-column", { method: "POST", body: JSON.stringify(b) }),
  sqlEditColumn: (b: EditColumnInput & { workspace: string }) =>
    req<WriteResult>("/api/sql/edit-column", { method: "POST", body: JSON.stringify(b) }),
  sqlCreateTable: (b: CreateTableInput & { workspace: string }) =>
    req<WriteResult>("/api/sql/create-table", { method: "POST", body: JSON.stringify(b) }),
  sqlDropTable: (b: DropTableInput & { workspace: string }) =>
    req<WriteResult>("/api/sql/drop-table", { method: "POST", body: JSON.stringify(b) }),
  sqlSchemaGraph: (w: string, schema: string) =>
    req<import("@querydeck/types").SqlSchemaGraph>(`/api/sql/schema-graph?${qs({ workspace: w, schema })}`),
  sqlCompletion: (w: string) => req<SqlCompletionResponse>(`/api/sql/completion?${qs({ workspace: w })}`),
  sqlObjects: (w: string, schema: string) =>
    req<SqlSchemaObjects>(`/api/sql/objects?${qs({ workspace: w, schema })}`),
  sqlDropColumn: (b: { workspace: string; schema: string; table: string; column: string }) =>
    req<WriteResult>("/api/sql/drop-column", { method: "POST", body: JSON.stringify(b) }),
  sqlCreateIndex: (b: {
    workspace: string;
    schema: string;
    table: string;
    name: string;
    columns: string[];
    unique?: boolean;
  }) => req<WriteResult>("/api/sql/create-index", { method: "POST", body: JSON.stringify(b) }),
  sqlDropIndex: (b: { workspace: string; schema: string; name: string }) =>
    req<WriteResult>("/api/sql/drop-index", { method: "POST", body: JSON.stringify(b) }),
  sqlTruncate: (b: { workspace: string; schema: string; table: string; restartIdentity?: boolean }) =>
    req<WriteResult>("/api/sql/truncate", { method: "POST", body: JSON.stringify(b) }),
  sqlRenameTable: (b: { workspace: string; schema: string; table: string; newName: string }) =>
    req<WriteResult>("/api/sql/rename-table", { method: "POST", body: JSON.stringify(b) }),
  sqlCreateSchema: (b: CreateSchemaInput & { workspace: string }) =>
    req<WriteResult>("/api/sql/create-schema", { method: "POST", body: JSON.stringify(b) }),
  sqlDropSchema: (b: DropSchemaInput & { workspace: string }) =>
    req<WriteResult>("/api/sql/drop-schema", { method: "POST", body: JSON.stringify(b) }),
  sqlCreateView: (b: CreateViewInput & { workspace: string }) =>
    req<WriteResult>("/api/sql/create-view", { method: "POST", body: JSON.stringify(b) }),
  sqlAddForeignKey: (b: AddForeignKeyInput & { workspace: string }) =>
    req<WriteResult>("/api/sql/add-foreign-key", { method: "POST", body: JSON.stringify(b) }),
  sqlDropConstraint: (b: DropConstraintInput & { workspace: string }) =>
    req<WriteResult>("/api/sql/drop-constraint", { method: "POST", body: JSON.stringify(b) }),
  sqlAddConstraint: (b: AddConstraintInput & { workspace: string }) =>
    req<WriteResult>("/api/sql/add-constraint", { method: "POST", body: JSON.stringify(b) }),
  sqlObjectDefinition: (
    w: string,
    b: { schema: string; kind: SqlObjectKind; name: string; identityArgs?: string; table?: string },
  ) => req<SqlObjectDefinition>(`/api/sql/object-definition?${qs({ workspace: w, ...b })}`),
  sqlTransaction: (b: { workspace: string; sql: string; requestId?: string }) =>
    req<QueryResult>("/api/sql/transaction", { method: "POST", body: JSON.stringify(b) }),
  sqlImport: (b: SqlImportInput) => {
    const { data, ...opts } = b;
    return postText<ImportResult>(
      `/api/sql/import?${qs({
        workspace: opts.workspace,
        schema: opts.schema,
        table: opts.table,
        format: opts.format,
        conflict: opts.conflict,
        conflictColumns: opts.conflictColumns?.length ? JSON.stringify(opts.conflictColumns) : undefined,
        columns: opts.columns?.length ? JSON.stringify(opts.columns) : undefined,
        header: opts.header,
        emptyAsNull: opts.emptyAsNull,
      })}`,
      data,
    );
  },

  // log
  log: (query: LogQuery = {}) => req<LogListResponse>(`/api/log?${qs(query)}`),
  purgeLog: (b: LogPurgeRequest) =>
    req<LogPurgeResponse>("/api/log/purge", { method: "POST", body: JSON.stringify(b) }),

  // personal saved queries (human-only editor snippets)
  savedQueries: (w: string) => req<SavedQueryPublic[]>(`/api/saved-queries?${qs({ workspace: w })}`),
  createSavedQuery: (b: {
    workspace: string;
    name: string;
    description?: string | null;
    definition: SavedQueryDefinition;
  }) => req<SavedQueryPublic>("/api/saved-queries", { method: "POST", body: JSON.stringify(b) }),
  updateSavedQuery: (
    id: string,
    b: { name?: string; description?: string | null; definition?: SavedQueryDefinition },
  ) => req<SavedQueryPublic>(`/api/saved-queries/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(b) }),
  deleteSavedQuery: (id: string) =>
    req<{ deleted: boolean }>(`/api/saved-queries/${encodeURIComponent(id)}`, { method: "DELETE" }),

  // mongo
  mongoDatabases: (w: string) => req<DatabaseRow[]>(`/api/mongo/databases?${qs({ workspace: w })}`),
  mongoCollections: (w: string, dbName: string) =>
    req<CollectionRow[]>(`/api/mongo/collections?${qs({ workspace: w, db: dbName })}`),
  mongoDescribe: (w: string, dbName: string, collection: string) =>
    req<DescribeCollection>(`/api/mongo/describe?${qs({ workspace: w, db: dbName, collection })}`),
  mongoSchemaGraph: (w: string, dbName: string) =>
    req<import("@querydeck/types").MongoSchemaGraph>(`/api/mongo/schema-graph?${qs({ workspace: w, db: dbName })}`),
  // schema canvas layout (remembered node positions)
  schemaLayout: (w: string, engine: "postgres" | "mongodb", scope: string) =>
    req<SchemaLayout | null>(`/api/schema-layout?${qs({ workspace: w, engine, scope })}`),
  saveSchemaLayout: (b: {
    workspace: string;
    engine: "postgres" | "mongodb";
    scope: string;
    positions: SchemaNodePositions;
    viewport?: SchemaViewport;
    hiddenNodes?: string[];
  }) => req<SchemaLayout>("/api/schema-layout", { method: "PUT", body: JSON.stringify(b) }),
  deleteSchemaLayout: (w: string, engine: "postgres" | "mongodb", scope: string) =>
    req<{ deleted: boolean }>(`/api/schema-layout?${qs({ workspace: w, engine, scope })}`, { method: "DELETE" }),
  mongoFind: (b: FindInput & { workspace: string }, signal?: AbortSignal) =>
    req<FindResponse>("/api/mongo/find", { method: "POST", body: JSON.stringify(b), signal }),
  mongoCount: (b: { workspace: string; db: string; collection: string; filter?: Record<string, unknown> }) =>
    req<CountResponse>("/api/mongo/count", { method: "POST", body: JSON.stringify(b) }),
  mongoAggregate: (b: AggregateInput & { workspace: string }) =>
    req<AggregateResponse>("/api/mongo/aggregate", { method: "POST", body: JSON.stringify(b) }),
  mongoDistinct: (b: MongoDistinctInput & { workspace: string }) =>
    req<MongoDistinctResponse>("/api/mongo/distinct", { method: "POST", body: JSON.stringify(b) }),
  mongoCancel: (requestId: string) =>
    req<CancelQueryResponse>("/api/mongo/cancel", { method: "POST", body: JSON.stringify({ requestId }) }),
  mongoWrite: (b: {
    workspace: string;
    op: MongoWriteOp;
    db: string;
    collection: string;
    filter?: Record<string, unknown>;
    document?: unknown;
    update?: unknown;
  }) => req<WriteResult>("/api/mongo/write", { method: "POST", body: JSON.stringify(b) }),
  mongoCreateCollection: (b: CreateCollectionInput & { workspace: string }) =>
    req<WriteResult>("/api/mongo/create-collection", { method: "POST", body: JSON.stringify(b) }),
  mongoDropCollection: (b: DropCollectionInput & { workspace: string }) =>
    req<WriteResult>("/api/mongo/drop-collection", { method: "POST", body: JSON.stringify(b) }),
  mongoCreateIndex: (b: {
    workspace: string;
    db: string;
    collection: string;
    name?: string;
    keys: MongoIndexKey[];
    unique?: boolean;
  }) => req<WriteResult>("/api/mongo/create-index", { method: "POST", body: JSON.stringify(b) }),
  mongoDropIndex: (b: { workspace: string; db: string; collection: string; name: string }) =>
    req<WriteResult>("/api/mongo/drop-index", { method: "POST", body: JSON.stringify(b) }),
  mongoDropDatabase: (b: { workspace: string; db: string }) =>
    req<WriteResult>("/api/mongo/drop-database", { method: "POST", body: JSON.stringify(b) }),
  mongoRenameCollection: (b: { workspace: string; db: string; collection: string; newName: string }) =>
    req<WriteResult>("/api/mongo/rename-collection", { method: "POST", body: JSON.stringify(b) }),
  mongoExplain: (b: MongoExplainInput & { workspace: string }) =>
    req<MongoExplainResponse>("/api/mongo/explain", { method: "POST", body: JSON.stringify(b) }),
  mongoHistory: (w: string, limit = 50) =>
    req<MongoHistoryEntry[]>(`/api/mongo/history?${qs({ workspace: w, limit })}`),
  mongoRoleScript: (workspace: string, mode: RoleScriptMode, role: string) =>
    req<{ script: string }>(`/api/mongo/role-script?${qs({ workspace, mode, role })}`),
  mongoImport: (b: MongoImportInput) => {
    const { data, ...opts } = b;
    return postText<ImportResult>(
      `/api/mongo/import?${qs({
        workspace: opts.workspace,
        db: opts.db,
        collection: opts.collection,
        format: opts.format,
        conflict: opts.conflict,
        columns: opts.columns?.length ? JSON.stringify(opts.columns) : undefined,
        header: opts.header,
        emptyAsNull: opts.emptyAsNull,
        inferTypes: opts.inferTypes,
      })}`,
      data,
    );
  },

  // settings
  encryptionStatus: () => req<EncryptionStatus>("/api/settings/encryption"),
  rotateEncryption: (passphrase: string) =>
    req<RotateEncryptionResponse>("/api/settings/encryption/rotate", {
      method: "POST",
      body: JSON.stringify({ passphrase }),
    }),
  uiPreferences: () => req<UiPreferences>("/api/settings/ui"),
  updateUiPreferences: (prefs: UiPreferences) =>
    req<UiPreferences>("/api/settings/ui", { method: "PUT", body: JSON.stringify(prefs) }),
  logRetention: () => req<LogRetentionResponse>("/api/settings/log-retention"),
  updateLogRetention: (retention: LogRetention) =>
    req<LogRetentionResponse>("/api/settings/log-retention", {
      method: "PUT",
      body: JSON.stringify({ retention }),
    }),

  // agents
  agents: () => req<AgentPublic[]>("/api/agents"),
  createAgent: (b: CreateAgentInput) =>
    req<CreateAgentResponse>("/api/agents", { method: "POST", body: JSON.stringify(b) }),
  revokeAgent: (id: string) =>
    req<{ revoked: boolean }>(`/api/agents/${encodeURIComponent(id)}/revoke`, { method: "POST" }),
  reactivateAgent: (id: string) =>
    req<{ revoked: boolean; reactivated: boolean }>(`/api/agents/${encodeURIComponent(id)}/reactivate`, {
      method: "POST",
    }),
  deleteAgent: (id: string) => req<{ deleted: boolean }>(`/api/agents/${encodeURIComponent(id)}`, { method: "DELETE" }),
  agentToken: (id: string) => req<AgentTokenResponse>(`/api/agents/${encodeURIComponent(id)}/token`),
  rotateAgentToken: (id: string) =>
    req<AgentTokenResponse>(`/api/agents/${encodeURIComponent(id)}/token/rotate`, { method: "POST" }),
  setAgentBinding: (id: string, workspaceIds: string[]) =>
    req<AgentPublic>(`/api/agents/${encodeURIComponent(id)}/binding`, {
      method: "PUT",
      body: JSON.stringify({ workspaceIds }),
    }),
  agentPermissions: (id: string) => req<EffectivePermissions>(`/api/agents/${encodeURIComponent(id)}/permissions`),
  setAgentPolicy: (id: string, workspaceId: string, policy: AgentPolicy) =>
    req<{ ok: boolean }>(`/api/agents/${encodeURIComponent(id)}/policies/${encodeURIComponent(workspaceId)}`, {
      method: "PUT",
      body: JSON.stringify(policy),
    }),
  policyVersions: (id: string, workspaceId: string, limit = 20) =>
    req<Array<{ id: number; policy: unknown; author: string; note: string | null; created_at: string }>>(
      `/api/agents/${encodeURIComponent(id)}/policies/${encodeURIComponent(workspaceId)}/versions?${qs({ limit })}`,
    ),

  // elevation grants
  grants: (params?: { agentId?: string; workspaceId?: string }) => {
    const query = qs(params ?? {});
    return req<ElevationGrantPublic[]>(`/api/grants${query ? `?${query}` : ""}`);
  },
  revokeGrant: (id: string) =>
    req<{ revoked: boolean }>(`/api/grants/${encodeURIComponent(id)}/revoke`, { method: "POST" }),

  // saved views
  views: (workspace?: string) => req<SavedViewPublic[]>(`/api/views?${qs({ workspace })}`),
  createView: (b: {
    workspaceId: string;
    name: string;
    description?: string;
    definition: SavedViewDefinition;
    params?: SavedViewParam[];
    sharedAgentIds?: string[];
  }) => req<SavedViewPublic>("/api/views", { method: "POST", body: JSON.stringify(b) }),
  updateView: (
    id: string,
    b: {
      name?: string;
      description?: string | null;
      definition?: SavedViewDefinition;
      params?: SavedViewParam[];
      sharedAgentIds?: string[];
    },
  ) => req<SavedViewPublic>(`/api/views/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(b) }),
  deleteView: (id: string) => req<{ deleted: boolean }>(`/api/views/${encodeURIComponent(id)}`, { method: "DELETE" }),
  runView: (id: string, params?: Record<string, unknown>) =>
    req<unknown>(`/api/views/${encodeURIComponent(id)}/run`, { method: "POST", body: JSON.stringify({ params }) }),

  // simulator
  simulate: (b: SimulationInput) =>
    req<SimulationResult>("/api/policies/simulate", { method: "POST", body: JSON.stringify(b) }),
};

export interface ExportQueryOptions {
  filters?: TableFilter[];
  sortBy?: string;
  sortDir?: SortDir;
}

export function exportUrl(
  workspace: string,
  schema: string,
  table: string,
  format: ExportFormat,
  opts: ExportQueryOptions = {},
) {
  return `/api/sql/export?${qs({
    workspace,
    schema,
    table,
    format,
    sortBy: opts.sortBy,
    sortDir: opts.sortBy ? (opts.sortDir ?? "asc") : undefined,
    filters: opts.filters?.length ? JSON.stringify(opts.filters) : undefined,
  })}`;
}

export interface MongoExportOptions {
  /** Filter/projection/sort as JSON text, exactly as the viewer holds them. */
  filter?: string;
  projection?: string;
  sort?: string;
}

/** Drop an empty JSON object so `{}` never bloats the URL. */
function nonEmptyJson(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const trimmed = text.trim();
  return trimmed === "" || trimmed === "{}" ? undefined : trimmed;
}

export function exportMongoUrl(
  workspace: string,
  db: string,
  collection: string,
  format: ExportFormat,
  opts: MongoExportOptions = {},
) {
  return `/api/mongo/export?${qs({
    workspace,
    db,
    collection,
    format,
    filter: nonEmptyJson(opts.filter),
    projection: nonEmptyJson(opts.projection),
    sort: nonEmptyJson(opts.sort),
  })}`;
}
