// Planner preflight (v2): cost budget + seq-scan guard. Only runs when the policy opts
// in (null cost / seqScanGuard=false is the default, so there is no extra round-trip).
import { QueryDeckError, effectiveCostBudget } from "@querydeck/core";
import type { SqlPolicy } from "@querydeck/types";
import type { PgClient } from "../connection/client.js";
import { runSql } from "./run.js";

export interface PlanInfo {
  cost: number;
  seqScanRows: number;
  nodes: string[];
}

interface PlanNode {
  "Node Type"?: string;
  "Total Cost"?: number;
  "Plan Rows"?: number;
  Plans?: PlanNode[];
}

function extractPlan(rows: Record<string, unknown>[]): PlanNode | null {
  const raw = rows[0]?.["QUERY PLAN"];
  try {
    const parsed = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
    if (Array.isArray(parsed)) return (parsed[0] as { Plan?: PlanNode })?.Plan ?? null;
    if (parsed && typeof parsed === "object") return (parsed as { Plan?: PlanNode }).Plan ?? null;
    return null;
  } catch {
    return null;
  }
}

function walkPlan(node: PlanNode, acc: { seqScanRows: number; nodes: string[] }): void {
  if (!node) return;
  acc.nodes.push(node["Node Type"] ?? "Unknown");
  if (node["Node Type"] === "Seq Scan") {
    acc.seqScanRows = Math.max(acc.seqScanRows, node["Plan Rows"] ?? 0);
  }
  for (const child of node.Plans ?? []) walkPlan(child, acc);
}

export async function readPlan(
  client: PgClient,
  sql: string,
  timeoutMs: number,
  params?: unknown[],
): Promise<PlanInfo> {
  const rows = await runSql(client, timeoutMs, `EXPLAIN (FORMAT JSON) ${sql}`, params);
  const plan = extractPlan(rows);
  if (!plan) return { cost: 0, seqScanRows: 0, nodes: [] };
  const acc = { seqScanRows: 0, nodes: [] as string[] };
  walkPlan(plan, acc);
  return { cost: plan["Total Cost"] ?? 0, seqScanRows: acc.seqScanRows, nodes: acc.nodes };
}

/** Throw when the plan exceeds the effective budget or trips the seq-scan guard. */
export async function enforcePlanPolicy(
  client: PgClient,
  sql: string,
  policy: SqlPolicy,
  timeoutMs: number,
  params?: unknown[],
): Promise<PlanInfo> {
  const budgets = [policy.controls.results.maxEstimatedCost, policy.sql.performance.maxCost].filter(
    (n): n is number => typeof n === "number",
  );
  const budget = budgets.length > 0 ? effectiveCostBudget(Math.min(...budgets)) : null;
  const seqGuard = policy.sql.performance.seqScanGuard;
  if (budget == null && !seqGuard) return { cost: 0, seqScanRows: 0, nodes: [] };

  const plan = await readPlan(client, sql, timeoutMs, params);
  if (budget != null && plan.cost > budget) {
    throw QueryDeckError.blocked(
      `estimated query cost ${Math.round(plan.cost)} exceeds the policy budget ${budget}`,
      "COST_BUDGET_EXCEEDED",
      403,
    );
  }
  if (seqGuard && plan.seqScanRows >= policy.sql.performance.largeTableRows) {
    throw QueryDeckError.blocked(
      `query would sequentially scan ~${plan.seqScanRows} rows; add an indexed predicate or raise the policy threshold`,
      "SEQ_SCAN_BLOCKED",
      403,
    );
  }
  return plan;
}
