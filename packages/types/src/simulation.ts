// Policy simulator types (v2). The simulator runs the SAME decision code as the live
// pipeline but never executes the query or returns data.
import type { SqlOperation, MongoOperation } from "./policy.js";

export type SimulationKind = "sql" | "mongo-find" | "mongo-aggregate";

export interface SimulationInput {
  agentId: string;
  workspaceId: string;
  kind: SimulationKind;
  sql?: string;
  db?: string;
  collection?: string;
  filter?: Record<string, unknown>;
  pipeline?: Record<string, unknown>[];
}

export interface SimulatedDecision {
  operation: SqlOperation | MongoOperation;
  scope: string;
  allowed: boolean;
  rule: string;
}

export interface SimulationResult {
  allowed: boolean;
  reason: string;
  rule: string;
  warnings: string[];
  decisions: SimulatedDecision[];
  estimatedCost?: number;
}
