// MCP saved-view tools (v2). Agents can list/run views explicitly shared with them or
// created by them (while bound); creating/editing/deleting their own views requires the
// policy's `controls.views.manage` toggle and definitions must conform to the agent's
// current policy. Every run still goes through the normal policy pipeline.
import {
  QueryDeckError,
  assertAgentCanManageViews,
  canAgentUseSavedView,
  createAgentSavedView,
  deleteAgentSavedView,
  getAgentWorkspaces,
  getSavedView,
  listSavedViewsForAgent,
  resolveAgentWorkspaceRef,
  resolveAgentWorkspaceRefAnyEngine,
  updateAgentSavedView,
} from "@querydeck/core";
import { runSqlSavedView, validateSqlSavedViewForAgent } from "@querydeck/sql";
import { runMongoSavedView, validateMongoSavedViewForAgent } from "@querydeck/mongo";
import { isSqlSavedViewDefinition, type SavedViewDefinition, type SavedViewParam } from "@querydeck/types";
import { db, actorOf, type AgentCtx } from "./context.js";

function engineForDefinition(definition: SavedViewDefinition): "postgres" | "mongodb" {
  return isSqlSavedViewDefinition(definition) ? "postgres" : "mongodb";
}

function resolveCreateWorkspace(ctx: AgentCtx, workspace: string | undefined, definition: SavedViewDefinition) {
  if (workspace && workspace.trim() !== "") {
    return resolveAgentWorkspaceRefAnyEngine(db, ctx.agent.id, workspace);
  }
  return resolveAgentWorkspaceRef(db, ctx.agent.id, undefined, engineForDefinition(definition));
}

function resolveViewRef(ctx: AgentCtx, viewRef: string, workspace: string | undefined) {
  const workspaceId =
    workspace && workspace.trim() !== ""
      ? resolveAgentWorkspaceRefAnyEngine(db, ctx.agent.id, workspace).id
      : undefined;
  const usable = listSavedViewsForAgent(db, ctx.agent.id, workspaceId);
  const view = usable.find((v) => v.id === viewRef) ?? usable.find((v) => v.name === viewRef);
  if (!view) {
    throw QueryDeckError.blocked(
      `saved view "${viewRef}" is not available to this agent — call list_saved_views`,
      "VIEW_NOT_SHARED",
      403,
    );
  }
  return view;
}

function validateDefinitionForAgent(
  ctx: AgentCtx,
  workspaceId: string,
  engine: "postgres" | "mongodb",
  definition: SavedViewDefinition,
  params: SavedViewParam[] = [],
): void {
  if (engine === "postgres") {
    validateSqlSavedViewForAgent(db, ctx.agent.id, workspaceId, definition, params);
  } else {
    validateMongoSavedViewForAgent(db, ctx.agent.id, workspaceId, definition, params);
  }
}

export const viewTools = {
  async list_saved_views(ctx: AgentCtx, args: { workspace?: string } = {}) {
    const workspaceId =
      args.workspace && args.workspace.trim() !== ""
        ? resolveAgentWorkspaceRefAnyEngine(db, ctx.agent.id, args.workspace).id
        : undefined;
    return JSON.stringify(listSavedViewsForAgent(db, ctx.agent.id, workspaceId));
  },

  async run_saved_view(ctx: AgentCtx, args: { view: string; workspace?: string; params?: Record<string, unknown> }) {
    const view = resolveViewRef(ctx, args.view, args.workspace);
    const fresh = getSavedView(db, view.id);
    if (!fresh || !canAgentUseSavedView(db, fresh, ctx.agent.id)) {
      throw QueryDeckError.blocked("saved view is no longer available to this agent", "VIEW_NOT_SHARED", 403);
    }
    const actor = actorOf(ctx);
    const result =
      fresh.engine === "postgres"
        ? await runSqlSavedView(db, actor, fresh, args.params ?? {})
        : await runMongoSavedView(db, actor, fresh, args.params ?? {});
    return JSON.stringify(result);
  },

  async create_saved_view(
    ctx: AgentCtx,
    args: {
      workspace?: string;
      name: string;
      description?: string;
      definition: SavedViewDefinition;
      params?: SavedViewParam[];
    },
  ) {
    const workspace = resolveCreateWorkspace(ctx, args.workspace, args.definition);
    assertAgentCanManageViews(db, ctx.agent.id, workspace.id, workspace.engine);
    validateDefinitionForAgent(ctx, workspace.id, workspace.engine, args.definition, args.params ?? []);
    const view = createAgentSavedView(db, ctx.agent.id, {
      workspaceId: workspace.id,
      name: args.name,
      description: args.description,
      definition: args.definition,
      params: args.params,
    });
    return JSON.stringify(view);
  },

  async update_saved_view(
    ctx: AgentCtx,
    args: {
      view: string;
      workspace?: string;
      name?: string;
      description?: string | null;
      definition?: SavedViewDefinition;
      params?: SavedViewParam[];
    },
  ) {
    const current = resolveViewRef(ctx, args.view, args.workspace);
    if (current.ownerAgentId !== ctx.agent.id) {
      throw QueryDeckError.blocked("only the agent that created this view can edit it", "VIEW_NOT_OWNED", 403);
    }
    const workspace = getAgentWorkspaces(db, ctx.agent.id).find((w) => w.id === current.workspaceId);
    if (!workspace) {
      throw QueryDeckError.blocked(
        `agent is not bound to workspace ${current.workspaceId}`,
        "WORKSPACE_NOT_BOUND",
        403,
      );
    }
    assertAgentCanManageViews(db, ctx.agent.id, workspace.id, workspace.engine);
    const definition = args.definition ?? current.definition;
    const params = args.params ?? current.params;
    validateDefinitionForAgent(ctx, workspace.id, workspace.engine, definition, params);
    const view = updateAgentSavedView(db, ctx.agent.id, current.id, {
      name: args.name,
      description: args.description,
      definition: args.definition,
      params: args.params,
    });
    return JSON.stringify(view);
  },

  async delete_saved_view(ctx: AgentCtx, args: { view: string; workspace?: string }) {
    const current = resolveViewRef(ctx, args.view, args.workspace);
    if (current.ownerAgentId !== ctx.agent.id) {
      throw QueryDeckError.blocked("only the agent that created this view can delete it", "VIEW_NOT_OWNED", 403);
    }
    deleteAgentSavedView(db, ctx.agent.id, current.id);
    return JSON.stringify({ deleted: true, id: current.id });
  },
};
