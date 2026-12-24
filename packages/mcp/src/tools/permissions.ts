// get_permissions tool — effective per-workspace permissions and the limits actually
// enforced. Deliberately does NOT expose the raw stored policy duplicate; returns a
// concise policy summary plus effective limits = min(global caps, policy limits).
import { LIMITS, effectiveLimits, getEffectivePermissions, resolveAgentWorkspaceRefAnyEngine } from "@querydeck/core";
import type { AgentPolicy } from "@querydeck/types";
import { WorkspaceRefSchema } from "@querydeck/types/zod";
import {
  HELP_TOOL_NAMES,
  META_TOOL_NAMES,
  MONGO_TOOL_NAMES,
  SQL_TOOL_NAMES,
} from "../transport/instructions.js";
import { db, type AgentCtx } from "./context.js";

function policySummary(policy: AgentPolicy) {
  const controls = policy.controls;
  return {
    preset: policy.preset,
    environment: policy.environment,
    operations: policy.operations,
    scopes: policy.scopes ?? [],
    effectiveLimits: effectiveLimits(policy.limits),
    controls: {
      dangerous: controls.dangerous,
      objects: controls.objects,
      fields: {
        mode: controls.fields.mode,
        secretPatterns: controls.fields.secretPatterns,
        allow: controls.fields.allow,
        deny: controls.fields.deny,
        perOperation: controls.fields.perOperation,
        forbidSelectStar: controls.fields.forbidSelectStar,
        forbidEmptyProjection: controls.fields.forbidEmptyProjection,
      },
      rows: controls.rows,
      results: controls.results,
      rate: controls.rate,
      audit: controls.audit,
      views: controls.views,
    },
    elevated: policy.elevated,
  };
}

export function getPermissions(
  ctx: AgentCtx,
  args: { workspace?: string } = {},
): string {
  const eff = getEffectivePermissions(db, ctx.agent.id);
  const selectedId = args.workspace?.trim()
    ? resolveAgentWorkspaceRefAnyEngine(db, ctx.agent.id, args.workspace).id
    : null;
  const entries = (eff?.workspaces ?? []).filter(
    (entry) => selectedId === null || entry.workspace?.id === selectedId,
  );
  const hasSql = entries.some((e) => e.workspace?.engine === "postgres");
  const hasMongo = entries.some((e) => e.workspace?.engine === "mongodb");
  const meta = META_TOOL_NAMES.length + 4 + HELP_TOOL_NAMES.length;
  return JSON.stringify({
    agent: { id: ctx.agent.id, name: ctx.agent.name },
    limits: {
      global: {
        maxRows: LIMITS.MAX_ROWS,
        maxBytes: LIMITS.MAX_RESULT_BYTES,
        timeoutMs: LIMITS.QUERY_TIMEOUT_MS,
        maxPageSize: LIMITS.MAX_PAGE_SIZE,
      },
      note: "effective limits = min(global caps, per-workspace policy.limits); enforced server-side on every operation",
    },
    tools: {
      total: meta + (hasSql ? SQL_TOOL_NAMES.length : 0) + (hasMongo ? MONGO_TOOL_NAMES.length : 0),
      sql: hasSql ? SQL_TOOL_NAMES.length : 0,
      mongo: hasMongo ? MONGO_TOOL_NAMES.length : 0,
      meta,
    },
    workspaces: entries.map((entry) => ({
      workspace: entry.workspace,
      binding: entry.binding,
      policyConfigured: entry.storedPolicy !== null,
      effectiveLimits: effectiveLimits(entry.policy?.limits),
      policy: entry.policy ? policySummary(entry.policy) : null,
    })),
  });
}
