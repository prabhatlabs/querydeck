import { describe, expect, test } from "bun:test";
import { DEFAULT_MONGO_POLICY } from "@querydeck/types";
import {
  isReplacementUpdate,
  scanCrossCollectionTargets,
  validateFilter,
  validatePipeline,
  validateUpdate,
} from "./pipeline.js";

function throws(fn: () => void): boolean {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}

describe("validatePipeline", () => {
  test("detects replacement documents vs operator/pipeline updates", () => {
    expect(isReplacementUpdate({ name: "a", nested: { x: 1 } })).toBe(true);
    expect(isReplacementUpdate({ $set: { name: "a" } })).toBe(false);
    expect(isReplacementUpdate([{ $set: { name: "a" } }])).toBe(false);
    expect(isReplacementUpdate({})).toBe(false);
    expect(isReplacementUpdate(null)).toBe(false);
  });

  test("accepts a normal read pipeline", () => {
    expect(() => validatePipeline([{ $match: { active: true } }, { $limit: 10 }])).not.toThrow();
  });

  test("blocks write-capable and cross-collection stages at the top level", () => {
    for (const op of ["$out", "$merge", "$lookup", "$graphLookup", "$unionWith"]) {
      expect(throws(() => validatePipeline([{ [op]: { from: "other" } }]))).toBe(true);
    }
  });

  test("REGRESSION: blocks blocked stages nested inside $facet", () => {
    expect(
      throws(() => validatePipeline([{ $facet: { a: [{ $lookup: { from: "other", pipeline: [], as: "x" } }] } }])),
    ).toBe(true);
    expect(throws(() => validatePipeline([{ $facet: { a: [{ $out: "evil" }] } }]))).toBe(true);
    expect(throws(() => validatePipeline([{ $facet: { a: [{ $graphLookup: { from: "x" } }] } }]))).toBe(true);
  });

  test("blocks server-side JS operators anywhere", () => {
    expect(throws(() => validatePipeline([{ $match: { $where: "true" } }]))).toBe(true);
    expect(throws(() => validatePipeline([{ $group: { _id: null, x: { $accumulator: {} } } }]))).toBe(true);
  });

  test("rejects malformed stages", () => {
    expect(throws(() => validatePipeline([{ $match: {}, $limit: 1 } as never]))).toBe(true);
    expect(throws(() => validatePipeline([null as never]))).toBe(true);
  });

  test("rejects deeply nested hostile JSON", () => {
    let nested: Record<string, unknown> = { $match: { a: 1 } };
    for (let i = 0; i < 80; i++) nested = { $facet: { a: [nested] } };
    expect(throws(() => validatePipeline([nested]))).toBe(true);
  });
});

describe("validateUpdate", () => {
  test("blocks blocked stages in an aggregation-pipeline update", () => {
    expect(throws(() => validateUpdate([{ $facet: { a: [{ $out: "evil" }] } }]))).toBe(true);
  });

  test("accepts ordinary update operators", () => {
    expect(() => validateUpdate({ $set: { name: "x" } })).not.toThrow();
  });

  test("rejects unknown $ operators", () => {
    expect(throws(() => validateUpdate({ $evil: { name: "x" } }))).toBe(true);
  });
});

describe("validateFilter", () => {
  test("blocks $where and non-object filters", () => {
    expect(throws(() => validateFilter({ $where: "true" }))).toBe(true);
    expect(throws(() => validateFilter([] as never))).toBe(true);
    expect(() => validateFilter({ active: true })).not.toThrow();
  });
});
describe("cross-collection stage validation (audit regressions)", () => {
  const base = () => {
    const p = structuredClone(DEFAULT_MONGO_POLICY);
    p.mongo.aggregate.lookup = { enabled: true, maxDepth: 2, collectionsAllow: ["other", "allowed"] };
    return p;
  };

  test("$unionWith string form is treated as a collection target", () => {
    expect(throws(() => validatePipeline([{ $unionWith: "other" }], base()))).toBe(false);
    expect(throws(() => validatePipeline([{ $unionWith: { coll: "allowed", pipeline: [] } }], base()))).toBe(false);
    expect(throws(() => validatePipeline([{ $unionWith: "not_allowed" }], base()))).toBe(true);
    const disabled = structuredClone(DEFAULT_MONGO_POLICY);
    expect(throws(() => validatePipeline([{ $unionWith: "other" }], disabled))).toBe(true);
    expect(scanCrossCollectionTargets([{ $unionWith: "other" }])).toEqual(["other"]);
  });

  test("malformed cross-collection stage forms are rejected", () => {
    const p = base();
    expect(throws(() => validatePipeline([{ $unionWith: 42 }], p))).toBe(true);
    expect(throws(() => validatePipeline([{ $unionWith: { pipeline: [] } }], p))).toBe(true);
    expect(throws(() => validatePipeline([{ $unionWith: { coll: "" } }], p))).toBe(true);
    expect(throws(() => validatePipeline([{ $lookup: "other" }], p))).toBe(true);
    expect(throws(() => validatePipeline([{ $lookup: { pipeline: [], as: "x" } }], p))).toBe(true);
    expect(throws(() => validatePipeline([{ $graphLookup: { from: "", as: "x" } }], p))).toBe(true);
  });

  test("nested $unionWith string inside $facet is still scanned", () => {
    const disabled = structuredClone(DEFAULT_MONGO_POLICY);
    expect(throws(() => validatePipeline([{ $facet: { a: [{ $unionWith: "other" }] } }], disabled))).toBe(true);
  });
});
