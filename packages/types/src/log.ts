import type { ActorType, PolicyDecision, RecordStatus } from "./engine.js";

export interface LogRow {
  id: number;
  ts: string;
  duration_ms: number | null;
  actor_type: ActorType;
  actor_id: string;
  workspace_id: string | null;
  operation: string;
  policy_decision: PolicyDecision;
  status: RecordStatus;
  summary: string | null;
  target: string | null;
  filter_hash: string | null;
  rows: number | null;
  deny_reason: string | null;
  rule: string | null;
  break_glass: number;
  query_text_mode: string | null;
  query_id: string | null;
  cost_estimate: number | null;
  prev_hash: string | null;
  row_hash: string | null;
  /** Structured replay payload (Mongo editor operations); null when not retained. */
  detail_json?: string | null;
}

export interface LogListResponse {
  scope: string;
  rows: LogRow[];
}

/** Server-side log query. Every field is optional; omitted fields mean "any". */
export interface LogQuery {
  limit?: number;
  actor?: string;
  status?: RecordStatus;
  policy?: PolicyDecision;
  workspace?: string;
  /** Match operations starting with this prefix (one string or any of several). */
  operationPrefix?: string | string[];
}

/** Manual purge requested from the Query Log page (human-only; never an MCP tool). */
export type LogPurgeScope = "all" | "older-than";

export interface LogPurgeRequest {
  scope: LogPurgeScope;
  /** Required when scope is "older-than": delete entries older than this many days. */
  days?: number;
}

export interface LogPurgeResponse {
  ok: boolean;
  deleted: number;
}
