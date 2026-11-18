export type Engine = "postgres" | "mongodb";
export type ActorType = "human" | "agent" | "system";
export type PolicyDecision = "allowed" | "blocked" | "n/a";
export type RecordStatus = "success" | "failure" | "blocked";

/** Who is performing an operation. Resolved server-side; never trusted from clients. */
export interface Actor {
  type: ActorType;
  id: string;
}

/** Effective per-operation limits: min(global LIMITS, agent policy limits). */
export interface EffectiveLimits {
  maxRows: number;
  maxBytes: number;
  timeoutMs: number;
}

/** Uniform result of structured write operations (both engines). */
export interface WriteResult {
  duration_ms: number;
  summary: string;
  result: unknown;
}

/** Server-built export download (both engines). */
export interface ExportPayload {
  body: string;
  contentType: string;
  filename: string;
  /** True when the export hit the row cap and does not contain the full table/collection. */
  truncated: boolean;
}

export const ENGINES: Engine[] = ["postgres", "mongodb"];
export const isEngine = (v: string): v is Engine => v === "postgres" || v === "mongodb";
