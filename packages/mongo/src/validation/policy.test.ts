import { describe, expect, test } from "bun:test";
import { DEFAULT_MONGO_POLICY } from "@querydeck/types";
import { QueryDeckError } from "@querydeck/core";
import { validateFilter, validatePipeline, validateUpdate } from "./pipeline.js";

function policy(patch: (p: ReturnType<typeof structuredClone<typeof DEFAULT_MONGO_POLICY>>) => void = () => {}) {
  const p = structuredClone(DEFAULT_MONGO_POLICY);
  patch(p);
  return p;
}

function codeOf(fn: () => void): string | undefined {
  try {
    fn();
    return undefined;
  } catch (err) {
    return err instanceof QueryDeckError ? err.code : "NON_QUERYDECK";
  }
}

describe("Mongo v2 policy validation", () => {
  test("empty filter can be denied", () => {
    const p = policy((x) => {
      x.mongo.find.emptyFilter = "deny";
    });
    expect(codeOf(() => validateFilter({}, p, { requireNonEmpty: true }))).toBe("MONGO_EMPTY_FILTER");
    expect(codeOf(() => validateFilter({ _id: 1 }, p, { requireNonEmpty: true }))).toBeUndefined();
  });

  test("aggregate allowlist blocks unlisted stages", () => {
    const p = policy((x) => {
      x.mongo.aggregate.mode = "allowlist";
      x.mongo.aggregate.stagesAllow = ["$match", "$limit"];
    });
    expect(codeOf(() => validatePipeline([{ $match: {} }, { $limit: 1 }], p))).toBeUndefined();
    expect(codeOf(() => validatePipeline([{ $match: {} }, { $group: { _id: "$x" } }], p))).toBe(
      "MONGO_PIPELINE_BLOCKED",
    );
  });

  test("$lookup is blocked unless enabled, and foreign collections can be allowlisted", () => {
    const sql = [{ $lookup: { from: "other", pipeline: [], as: "x" } }];
    expect(codeOf(() => validatePipeline(sql, policy()))).toBe("MONGO_PIPELINE_BLOCKED");
    const enabled = policy((x) => {
      x.mongo.aggregate.lookup.enabled = true;
      x.mongo.aggregate.lookup.collectionsAllow = ["allowed"];
    });
    expect(codeOf(() => validatePipeline(sql, enabled))).toBe("MONGO_LOOKUP_DENIED");
    const ok = policy((x) => {
      x.mongo.aggregate.lookup.enabled = true;
      x.mongo.aggregate.lookup.collectionsAllow = ["other"];
    });
    expect(codeOf(() => validatePipeline(sql, ok))).toBeUndefined();
  });

  test("$facet branches are capped", () => {
    const p = policy((x) => {
      x.mongo.aggregate.facet.enabled = true;
      x.mongo.aggregate.facet.maxBranches = 1;
    });
    expect(codeOf(() => validatePipeline([{ $facet: { a: [], b: [] } }], p))).toBe("MONGO_FACET_TOO_WIDE");
  });

  test("update operators come from the policy allowlist", () => {
    const p = policy((x) => {
      x.mongo.writes.updateOpsAllow = ["$set"];
    });
    expect(codeOf(() => validateUpdate({ $set: { a: 1 } }, p))).toBeUndefined();
    expect(codeOf(() => validateUpdate({ $rename: { a: "b" } }, p))).toBe("MONGO_UPDATE_BLOCKED");
  });

  test("replacement updates are refused when disabled", () => {
    const p = policy((x) => {
      x.mongo.writes.replacement = false;
    });
    expect(codeOf(() => validateUpdate({ a: 1 }, p))).toBe("MONGO_REPLACEMENT_DENIED");
  });

  test("server-side JavaScript stays blocked regardless of policy", () => {
    const p = policy((x) => {
      x.mongo.aggregate.mode = "denylist";
    });
    expect(codeOf(() => validateFilter({ $where: "this.x" }, p))).toBe("MONGO_FILTER_BLOCKED");
    expect(codeOf(() => validatePipeline([{ $match: { $expr: { $function: {} } } }], p))).toBe(
      "MONGO_PIPELINE_BLOCKED",
    );
  });
});
