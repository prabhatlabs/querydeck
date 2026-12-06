// MCP saved-view tools (v2). Only views explicitly shared with the agent are listed or
// runnable, and every run still goes through the normal policy pipeline.
import { QueryDeckError, getSavedView, isSavedViewShared, listSavedViewsForAgent } from "@querydeck/core";
import { runSqlSavedView } from "@querydeck/sql";
import { runMongoSavedView } from "@querydeck/mongo";
import { db, actorOf, type AgentCtx } from "./context.js";

export const viewTools = {
  async list_saved_views(ctx: AgentCtx) {
    return JSON.stringify(listSavedViewsForAgent(db, ctx.agent.id));
  },

  async run_saved_view(ctx: AgentCtx, args: { view: string; params?: Record<string, unknown> }) {
    const shared = listSavedViewsForAgent(db, ctx.agent.id);
    const view = shared.find((v) => v.id === args.view) ?? shared.find((v) => v.name === args.view);
    if (!view) {
      throw QueryDeckError.blocked(
        `saved view "${args.view}" is not shared with this agent — call list_saved_views`,
        "VIEW_NOT_SHARED",
        403,
      );
    }
    const fresh = getSavedView(db, view.id);
    if (!fresh || !isSavedViewShared(db, fresh, ctx.agent.id)) {
      throw QueryDeckError.blocked("saved view is no longer shared with this agent", "VIEW_NOT_SHARED", 403);
    }
    const actor = actorOf(ctx);
    const result =
      fresh.engine === "postgres"
        ? await runSqlSavedView(db, actor, fresh, args.params ?? {})
        : await runMongoSavedView(db, actor, fresh, args.params ?? {});
    return JSON.stringify(result);
  },
};
