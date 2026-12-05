// Re-export shared types so consumers can import them from @querydeck/core too.
export type {
  Engine,
  Actor,
  ActorType,
  EffectiveLimits,
  WriteResult,
  ExportPayload,
  WorkspaceRow,
  LogRow,
  PolicyDecision,
  RecordStatus,
} from "@querydeck/types";
export type Workspace = import("@querydeck/types").WorkspaceRow;
