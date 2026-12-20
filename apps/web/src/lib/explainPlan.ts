// Normalizes EXPLAIN output into one tree shape for the shared plan viewer.
// PostgreSQL: FORMAT JSON (arrays of Plan nodes, or a single plan object), with a
// graceful null when the output is plain text (user-typed EXPLAIN).
// MongoDB: the executionStats document's winningPlan (inputStage/inputStages).

export interface ExplainNode {
  label: string;
  /** Extra lines under the node (filters, index names, sort keys). */
  details: string[];
  /** Compact badges for costs and row counts. */
  metrics: string[];
  children: ExplainNode[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function metric(label: string, value: unknown): string | null {
  const n = num(value);
  return n === null ? null : `${label} ${n.toLocaleString()}`;
}

function stringDetail(label: string, value: unknown): string | null {
  if (typeof value === "string" && value.length > 0) return `${label}: ${value}`;
  if (Array.isArray(value) && value.length > 0) return `${label}: ${value.join(", ")}`;
  return null;
}

const PG_DETAILS: [string, string][] = [
  ["Relation", "Relation Name"],
  ["Schema", "Schema"],
  ["Alias", "Alias"],
  ["Index", "Index Name"],
  ["Join Type", "Join Type"],
  ["Filter", "Filter"],
  ["Index Cond", "Index Cond"],
  ["Hash Cond", "Hash Cond"],
  ["Merge Cond", "Merge Cond"],
  ["Recheck Cond", "Recheck Cond"],
  ["Sort Key", "Sort Key"],
  ["Group Key", "Group Key"],
  ["CTE Name", "CTE Name"],
];

function pgPlanNode(plan: Record<string, unknown>): ExplainNode {
  const details = PG_DETAILS.map(([label, key]) => stringDetail(label, plan[key])).filter(
    (d): d is string => d !== null,
  );
  const metrics = [
    metric("cost", plan["Total Cost"]),
    metric("rows", plan["Plan Rows"]),
    metric("actual rows", plan["Actual Rows"]),
    metric("actual time", plan["Actual Total Time"]),
    metric("removed", plan["Rows Removed by Filter"]),
    metric("loops", plan["Actual Loops"]),
  ].filter((m): m is string => m !== null);
  const children = Array.isArray(plan.Plans) ? plan.Plans.filter(isObject).map((child) => pgPlanNode(child)) : [];
  return { label: String(plan["Node Type"] ?? "Plan"), details, metrics, children };
}

/** PostgreSQL EXPLAIN JSON: `[{"Plan": {...}, "Planning Time": n, "Execution Time": n}]`. */
function fromPostgres(raw: unknown): ExplainNode | null {
  const entries = Array.isArray(raw)
    ? raw
    : isObject(raw) && Array.isArray(raw["QUERY PLAN"])
      ? raw["QUERY PLAN"]
      : isObject(raw) && isObject(raw.Plan)
        ? [raw]
        : null;
  const root = entries?.find(isObject);
  if (!root || !isObject(root.Plan)) return null;
  const node = pgPlanNode(root.Plan);
  const timings = [metric("planning", root["Planning Time"]), metric("execution", root["Execution Time"])].filter(
    (m): m is string => m !== null,
  );
  if (timings.length > 0) {
    node.children.push({ label: "Query totals", details: [], metrics: timings, children: [] });
  }
  return node;
}

function mongoStageNode(stage: Record<string, unknown>): ExplainNode {
  const details = [
    stringDetail("index", stage.indexName),
    stage.keyPattern !== undefined ? `keys: ${JSON.stringify(stage.keyPattern)}` : null,
    stringDetail("direction", stage.direction),
    stage.filter !== undefined ? `filter: ${JSON.stringify(stage.filter)}` : null,
    stage.indexBounds !== undefined ? `bounds: ${JSON.stringify(stage.indexBounds)}` : null,
  ].filter((d): d is string => d !== null);
  const metrics = [
    metric("docs", stage.docsExamined),
    metric("keys", stage.keysExamined),
    metric("returned", stage.nReturned),
    metric("time ms", stage.executionTimeMillisEstimate),
  ].filter((m): m is string => m !== null);
  const children: ExplainNode[] = [];
  if (isObject(stage.inputStage)) children.push(mongoStageNode(stage.inputStage));
  if (Array.isArray(stage.inputStages)) {
    for (const child of stage.inputStages) if (isObject(child)) children.push(mongoStageNode(child));
  }
  return { label: String(stage.stage ?? "stage"), details, metrics, children };
}

/** MongoDB explain (executionStats verbosity) serialized to plain JSON. */
function fromMongo(raw: unknown): ExplainNode | null {
  if (!isObject(raw)) return null;
  const planner = isObject(raw.queryPlanner) ? raw.queryPlanner : null;
  const winning = planner && isObject(planner.winningPlan) ? planner.winningPlan : null;
  if (!winning) return null;
  // Sharded plans nest the real stage under a shard node; walk to the first stage.
  let rootStage = winning;
  while (!rootStage.stage) {
    const next = isObject(rootStage.inputStage)
      ? rootStage.inputStage
      : isObject(rootStage.queryPlan)
        ? rootStage.queryPlan
        : isObject(rootStage.winningPlan)
          ? rootStage.winningPlan
          : Array.isArray(rootStage.shards)
            ? rootStage.shards.find(isObject)
            : undefined;
    if (!isObject(next)) break;
    rootStage = next;
  }
  const node = mongoStageNode(rootStage);
  const stats = isObject(raw.executionStats) ? raw.executionStats : null;
  const metrics = stats
    ? [
        metric("returned", stats.nReturned),
        metric("keys", stats.totalKeysExamined),
        metric("docs", stats.totalDocsExamined),
        metric("time ms", stats.executionTimeMillis),
      ].filter((m): m is string => m !== null)
    : [];
  if (metrics.length > 0) {
    node.children.push({ label: "Execution stats", details: [], metrics, children: [] });
  }
  return node;
}

/** Tree for the given engine, or null when the output can't be structured (raw view). */
export function parseExplainPlan(engine: "postgres" | "mongo", raw: unknown): ExplainNode | null {
  return engine === "postgres" ? fromPostgres(raw) : fromMongo(raw);
}
