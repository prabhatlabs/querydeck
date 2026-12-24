import { describe, expect, test } from "bun:test";
import { DEFAULT_MONGO_POLICY } from "@querydeck/types";
import { simulateMongoAggregate, simulateMongoFind } from "./simulate.js";

function policy(patch: (p: typeof DEFAULT_MONGO_POLICY) => void = () => {}) {
  const p = structuredClone(DEFAULT_MONGO_POLICY);
  patch(p);
  return p;
}

describe("Mongo policy simulator parity", () => {
  test("enforces object allow/deny controls", () => {
    const p = policy((x) => {
      x.controls.objects.databasesAllow = ["app"];
      x.controls.objects.tablesDeny = ["secrets"];
    });
    expect(simulateMongoFind(p, "admin", "users", { _id: 1 }).rule).toBe("OBJECT_DENIED");
    expect(simulateMongoFind(p, "app", "secrets", { _id: 1 }).rule).toBe("OBJECT_DENIED");
    expect(simulateMongoFind(p, "app", "users", { _id: 1 }).allowed).toBe(true);
  });

  test("enforces full-scan and cross-collection tiers for find and aggregate", () => {
    const p = policy();
    expect(simulateMongoFind(p, "app", "users", {}).rule).toBe("DANGEROUS_READ_DENIED");
    expect(simulateMongoFind(p, "app", "users", { _id: 1 }).allowed).toBe(true);
    expect(simulateMongoAggregate(p, "app", "users", [{ $project: { name: 1 } }]).rule).toBe(
      "DANGEROUS_READ_DENIED",
    );
    expect(
      simulateMongoAggregate(p, "app", "users", [{ $match: { active: true } }, { $project: { name: 1 } }]).allowed,
    ).toBe(true);

    const lookup = policy((x) => {
      x.mongo.aggregate.lookup.enabled = true;
      x.mongo.aggregate.lookup.collectionsAllow = ["orders"];
      x.controls.dangerous.crossCollection = false;
    });
    const pipeline = [
      { $match: { _id: 1 } },
      { $lookup: { from: "orders", localField: "_id", foreignField: "user_id", as: "o" } },
    ];
    expect(simulateMongoAggregate(lookup, "app", "users", pipeline).rule).toBe("DANGEROUS_READ_DENIED");
    lookup.controls.dangerous.crossCollection = true;
    expect(simulateMongoAggregate(lookup, "app", "users", pipeline).allowed).toBe(true);
  });
});
