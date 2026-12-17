// Ergonomic workspace selection for MCP tools. The canonical reference is the workspace
// ID from list_workspaces; a display name is accepted only when it resolves unambiguously
// among the AGENT'S OWN bound workspaces. This helper resolves references — it is NOT
// authorization: every engine service still runs guard* on the resolved ID (§4.3).
import type { AgentWorkspace, Engine } from "@querydeck/types";
import type { Db } from "../db/client.js";
import { QueryDeckError } from "../errors.js";
import { getAgentWorkspaces } from "./identity.js";

const ENGINE_LABEL: Record<Engine, string> = {
  postgres: "Postgres",
  mongodb: "MongoDB",
};

function describe(workspaces: AgentWorkspace[]): string {
  return workspaces.map((w) => `${w.id} (${w.name})`).join(", ");
}

function engineMismatch(workspace: AgentWorkspace, engine: Engine): QueryDeckError {
  return QueryDeckError.blocked(
    `workspace "${workspace.name}" is ${workspace.engine}, but this tool needs ${ENGINE_LABEL[engine]}; call list_workspaces for the ${ENGINE_LABEL[engine]} workspace id`,
    "ENGINE_MISMATCH",
    400,
  );
}

/**
 * Resolve an MCP tool's `workspace` argument to a bound workspace ID.
 * - Omitted / empty: the single bound workspace of the required engine; otherwise a
 *   clear error (zero bound, or several bound with their IDs listed).
 * - Supplied: exact bound ID first, then an exact/case-insensitive bound name.
 *   Names are never matched against workspaces the agent is not bound to, and an
 *   ambiguous name is refused rather than guessed.
 */
export function resolveAgentWorkspaceRef(
  db: Db,
  agentId: string,
  ref: string | undefined,
  engine: Engine,
): AgentWorkspace {
  const bound = getAgentWorkspaces(db, agentId);
  const usable = bound.filter((w) => w.engine === engine);

  if (ref === undefined || ref.trim() === "") {
    if (usable.length === 1) return usable[0]!;
    if (usable.length === 0) {
      throw QueryDeckError.blocked(
        `agent is not bound to any ${ENGINE_LABEL[engine]} workspace — call list_workspaces`,
        "WORKSPACE_NOT_BOUND",
        403,
      );
    }
    throw QueryDeckError.blocked(
      `this agent is bound to ${usable.length} ${ENGINE_LABEL[engine]} workspaces — pass workspace (the id from list_workspaces): ${describe(usable)}`,
      "WORKSPACE_AMBIGUOUS",
      400,
    );
  }

  const value = ref.trim();
  const byId = usable.find((w) => w.id === value);
  if (byId) return byId;

  // The ref may be a valid bound workspace, just for the wrong engine — say so explicitly.
  const otherEngineById = bound.find((w) => w.id === value);
  if (otherEngineById) throw engineMismatch(otherEngineById, engine);

  const names = usable.filter((w) => w.name === value);
  const candidates = names.length > 0 ? names : usable.filter((w) => w.name.toLowerCase() === value.toLowerCase());
  if (candidates.length === 1) return candidates[0]!;
  if (candidates.length > 1) {
    throw QueryDeckError.blocked(
      `workspace name "${value}" is ambiguous — pass the id instead: ${describe(candidates)}`,
      "WORKSPACE_AMBIGUOUS",
      400,
    );
  }

  const otherEngineByName = bound.find((w) => w.name.toLowerCase() === value.toLowerCase());
  if (otherEngineByName) throw engineMismatch(otherEngineByName, engine);

  throw QueryDeckError.blocked(
    `agent is not bound to workspace "${value}" (use the id from list_workspaces, not a display name)${
      usable.length > 0 ? `; available ${ENGINE_LABEL[engine]} workspaces: ${describe(usable)}` : ""
    }`,
    "WORKSPACE_NOT_BOUND",
    403,
  );
}

/**
 * Resolve a workspace reference when the tool accepts workspaces of either engine
 * (e.g. the generic saved-view tools). Same bound-only rules as resolveAgentWorkspaceRef.
 */
export function resolveAgentWorkspaceRefAnyEngine(db: Db, agentId: string, ref: string): AgentWorkspace {
  const bound = getAgentWorkspaces(db, agentId);
  const value = ref.trim();
  if (!value) {
    throw QueryDeckError.blocked(
      "a workspace reference is required — call list_workspaces",
      "WORKSPACE_NOT_BOUND",
      400,
    );
  }
  const byId = bound.find((w) => w.id === value);
  if (byId) return byId;
  const exact = bound.filter((w) => w.name === value);
  const candidates = exact.length > 0 ? exact : bound.filter((w) => w.name.toLowerCase() === value.toLowerCase());
  if (candidates.length === 1) return candidates[0]!;
  if (candidates.length > 1) {
    throw QueryDeckError.blocked(
      `workspace name "${value}" is ambiguous — pass the id instead: ${describe(candidates)}`,
      "WORKSPACE_AMBIGUOUS",
      400,
    );
  }
  throw QueryDeckError.blocked(
    `agent is not bound to workspace "${value}" (use the id from list_workspaces, not a display name)${
      bound.length > 0 ? `; available workspaces: ${describe(bound)}` : ""
    }`,
    "WORKSPACE_NOT_BOUND",
    403,
  );
}
