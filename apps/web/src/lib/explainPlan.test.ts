import { describe, expect, test } from "bun:test";
import { parseExplainPlan } from "./explainPlan";

const pgJson = [
  {
    Plan: {
      "Node Type": "Hash Join",
      "Join Type": "Inner",
      "Hash Cond": "(o.user_id = u.id)",
      "Total Cost": 42.5,
      "Plan Rows": 10,
      "Actual Rows": 8,
      "Actual Total Time": 0.42,
      Plans: [
        { "Node Type": "Seq Scan", "Relation Name": "orders", Alias: "o", "Plan Rows": 100 },
        {
          "Node Type": "Hash",
          Plans: [{ "Node Type": "Index Scan", "Relation Name": "users", "Index Name": "users_pkey" }],
        },
      ],
    },
    "Planning Time": 0.1,
    "Execution Time": 0.5,
  },
];

const mongoJson = {
  queryPlanner: {
    namespace: "app.users",
    winningPlan: {
      stage: "FETCH",
      filter: { age: { $gt: 30 } },
      inputStage: {
        stage: "IXSCAN",
        indexName: "age_1",
        keyPattern: { age: 1 },
        direction: "forward",
      },
    },
  },
  executionStats: { nReturned: 3, totalKeysExamined: 5, totalDocsExamined: 3, executionTimeMillis: 1 },
};

describe("parseExplainPlan", () => {
  test("postgres JSON becomes a nested tree with metrics and totals", () => {
    const tree = parseExplainPlan("postgres", pgJson);
    expect(tree?.label).toBe("Hash Join");
    expect(tree?.details).toContain("Join Type: Inner");
    expect(tree?.details).toContain("Hash Cond: (o.user_id = u.id)");
    expect(tree?.metrics).toContain("rows 10");
    expect(tree?.metrics).toContain("actual rows 8");
    expect(tree?.children.map((c) => c.label)).toEqual(["Seq Scan", "Hash", "Query totals"]);
    expect(tree?.children[0]?.details).toContain("Relation: orders");
    expect(tree?.children[1]?.children[0]?.details).toContain("Index: users_pkey");
    expect(tree?.children[2]?.metrics).toEqual(["planning 0.1", "execution 0.5"]);
  });

  test("accepts the raw query-plan wrapper and a bare plan object", () => {
    expect(parseExplainPlan("postgres", { "QUERY PLAN": pgJson })?.label).toBe("Hash Join");
    expect(parseExplainPlan("postgres", pgJson[0])?.label).toBe("Hash Join");
  });

  test("plain-text EXPLAIN rows fall back to null (raw view)", () => {
    expect(parseExplainPlan("postgres", [{ "QUERY PLAN": "Seq Scan on users  (cost=0.00..1.01 rows=1)" }])).toBeNull();
    expect(parseExplainPlan("postgres", [])).toBeNull();
  });

  test("mongo explain renders the winning plan chain and execution stats", () => {
    const tree = parseExplainPlan("mongo", mongoJson);
    expect(tree?.label).toBe("FETCH");
    expect(tree?.details).toContain('filter: {"age":{"$gt":30}}');
    expect(tree?.children[0]?.label).toBe("IXSCAN");
    expect(tree?.children[0]?.details).toContain("index: age_1");
    expect(tree?.children[0]?.details).toContain('keys: {"age":1}');
    expect(tree?.children[1]?.label).toBe("Execution stats");
    expect(tree?.children[1]?.metrics).toEqual(["returned 3", "keys 5", "docs 3", "time ms 1"]);
  });

  test("mongo inputStages become sibling children", () => {
    const tree = parseExplainPlan("mongo", {
      queryPlanner: {
        winningPlan: { stage: "OR", inputStages: [{ stage: "IXSCAN" }, { stage: "COLLSCAN" }] },
      },
    });
    expect(tree?.children.map((c) => c.label)).toEqual(["IXSCAN", "COLLSCAN"]);
  });

  test("mongo without a winning plan falls back to null", () => {
    expect(parseExplainPlan("mongo", { ok: 1 })).toBeNull();
    expect(parseExplainPlan("mongo", "nope")).toBeNull();
  });
});
