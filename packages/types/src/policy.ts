export interface SqlPolicy {
  operations: { read: boolean; insert: boolean; update: boolean; delete: boolean; ddl: boolean };
  limits: { maxRows: number; maxBytes: number; timeoutMs: number };
  scopes?: Array<{
    scope: "workspace" | "schema" | "table";
    schema?: string;
    table?: string;
    operations: SqlPolicy["operations"];
  }>;
}

export interface MongoPolicy {
  operations: { find: boolean; aggregate: boolean; insert: boolean; update: boolean; delete: boolean };
  limits: { maxDocs: number; maxBytes: number; timeoutMs: number };
  scopes?: Array<{
    scope: "workspace" | "db" | "collection";
    db?: string;
    collection?: string;
    operations: MongoPolicy["operations"];
  }>;
}

export type AgentPolicy = SqlPolicy | MongoPolicy;

export const DEFAULT_SQL_POLICY: SqlPolicy = {
  operations: { read: true, insert: false, update: false, delete: false, ddl: false },
  limits: { maxRows: 1000, maxBytes: 5_000_000, timeoutMs: 30_000 },
};

export const DEFAULT_MONGO_POLICY: MongoPolicy = {
  operations: { find: true, aggregate: true, insert: false, update: false, delete: false },
  limits: { maxDocs: 1000, maxBytes: 5_000_000, timeoutMs: 30_000 },
};

export type SqlOperation = keyof SqlPolicy["operations"];
export type MongoOperation = keyof MongoPolicy["operations"];
