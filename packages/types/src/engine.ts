export type Engine = "postgres" | "mongodb";
export type ActorType = "human" | "agent" | "system";
export type PolicyDecision = "allowed" | "blocked" | "n/a";
export type RecordStatus = "success" | "failure" | "blocked";

export const ENGINES: Engine[] = ["postgres", "mongodb"];
export const isEngine = (v: string): v is Engine => v === "postgres" || v === "mongodb";
