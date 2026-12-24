import { describe, expect, test } from "bun:test";
import { QueryDeckError } from "@querydeck/core";
import { DEFAULT_MONGO_POLICY } from "@querydeck/types";
import type { Collection, Document } from "mongodb";
import {
  applyRowFilters,
  maskMongoAggregateDocuments,
  mongoFilterHash,
  resolveMongoAgeFilter,
} from "./executor.js";

function policy(patch: (p: typeof DEFAULT_MONGO_POLICY) => void = () => {}) {
  const p = structuredClone(DEFAULT_MONGO_POLICY);
  patch(p);
  return p;
}

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
    return undefined;
  } catch (err) {
    return err instanceof QueryDeckError ? err.code : "NON_QUERYDECK";
  }
}

describe("Mongo audit filter hashing", () => {
  test("hashes filters stably regardless of key order and changes with values", () => {
    const a = mongoFilterHash({ role: "member", _id: { $lte: 5 } });
    const b = mongoFilterHash({ _id: { $lte: 5 }, role: "member" });
    const c = mongoFilterHash({ role: "admin", _id: { $lte: 5 } });
    expect(a.startsWith("sha256:")).toBe(true);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe("Mongo row filters and age window", () => {
  test("mandatory/default JSON filters merge with $and and extra clauses", () => {
    const p = policy((x) => {
      x.controls.rows.mandatoryFilters = ['{"tenant": 1}'];
      x.controls.rows.defaultFilters = ['{"deleted_at": null}'];
    });
    expect(applyRowFilters({}, p)).toEqual({ $and: [{ tenant: 1 }, { deleted_at: null }] });
    expect(applyRowFilters({ active: true }, p, [{ score: { $gte: 5 } }])).toEqual({
      $and: [{ active: true }, { tenant: 1 }, { deleted_at: null }, { score: { $gte: 5 } }],
    });
  });

  test("invalid row filter JSON fails closed", () => {
    const p = policy((x) => {
      x.controls.rows.mandatoryFilters = ["not-json"];
    });
    expect(codeOf(() => applyRowFilters({}, p))).toBe("MONGO_ROW_FILTER_INVALID");
  });

  test("resolveMongoAgeFilter uses created_at or a date field and fails closed when none exists", async () => {
    const p = policy((x) => {
      x.controls.rows.maxAgeDays = 30;
    });
    const col = { findOne: async () => ({ _id: 1, created_at: new Date(), name: "x" }) } as unknown as Pick<
      Collection<Document>,
      "findOne"
    >;
    const filter = await resolveMongoAgeFilter(col, p, 1000, false);
    expect(Object.keys(filter ?? {})).toEqual(["created_at"]);
    expect((filter as Record<string, { $gte: Date }>).created_at.$gte).toBeInstanceOf(Date);
    expect(await resolveMongoAgeFilter(col, p, 1000, true)).toBeNull();
    expect(
      await resolveMongoAgeFilter(
        { findOne: async () => null } as unknown as Pick<Collection<Document>, "findOne">,
        p,
        1000,
        false,
      ),
    ).toBeNull();
    await expect(
      resolveMongoAgeFilter(
        { findOne: async () => ({ _id: 1, name: "x" }) } as unknown as Pick<Collection<Document>, "findOne">,
        p,
        1000,
        false,
      ),
    ).rejects.toMatchObject({ code: "MAX_AGE_UNENFORCEABLE" });
  });
});

describe("Mongo aggregate lineage masking", () => {
  test("projection aliases, addFields aliases and group references mask protected sources", () => {
    const p = policy((x) => {
      x.controls.rows.piiClasses = { secrets: ["email", "ssn"] };
    });
    const docs = [{ id: "x", email: "alice@example.com", ssn: "123-45-6789", amount: 5 }];
    const projected = maskMongoAggregateDocuments(
      [{ $project: { id: "$email", amount: "$amount" } }],
      [{ id: docs[0]!.email, amount: 5 }],
      "secrets",
      p,
    );
    expect(projected[0]!.id).toBe("[REDACTED]");
    expect(projected[0]!.amount).toBe(5);

    const added = maskMongoAggregateDocuments(
      [{ $addFields: { alias: "$ssn" } }, { $project: { alias: 1 } }],
      [{ alias: "123-45-6789" }],
      "secrets",
      p,
    );
    expect(added[0]!.alias).toBe("[REDACTED]");

    const grouped = maskMongoAggregateDocuments(
      [{ $group: { _id: "$email", total: { $sum: "$amount" } } }],
      [{ _id: "alice@example.com", total: 7 }],
      "secrets",
      p,
    );
    expect(grouped[0]!._id).toBe("[REDACTED]");
    expect(grouped[0]!.total).toBe(7);
  });

  test("JSON key masking still handles nested secret fields when top-level passes", () => {
    const p = policy();
    const out = maskMongoAggregateDocuments(
      [{ $match: { active: true } }],
      [{ profile: { password: "hunter2", name: "Alice" } }],
      "users",
      p,
    );
    const profile = out[0]!.profile as Record<string, unknown>;
    expect(profile.password).toBe("[REDACTED]");
    expect(profile.name).toBe("Alice");
  });

  test("masks aliased fields inside $lookup and $unionWith pipelines under target collection rules", () => {
    const p = policy((x) => {
      x.controls.fields.secretPatterns = ["secret", "password", "token"];
    });
    const lookup = maskMongoAggregateDocuments(
      [
        { $match: { _id: 1 } },
        {
          $lookup: {
            from: "others",
            let: { id: "$_id" },
            pipeline: [{ $project: { _id: 0, x: "$secret", label: 1 } }],
            as: "joined",
          },
        },
      ],
      [{ _id: 1, joined: [{ x: "foreign_secret", label: "safe" }] }],
      "users",
      p,
    );
    expect((lookup[0]!.joined as Array<Record<string, unknown>>)[0]).toEqual({
      x: "[REDACTED]",
      label: "safe",
    });

    const union = maskMongoAggregateDocuments(
      [{ $match: { _id: 1 } }, { $unionWith: { coll: "others", pipeline: [{ $project: { x: "$secret" } }] } }],
      [{ _id: 1, x: "foreign_secret" }],
      "users",
      p,
    );
    expect(union[0]!.x).toBe("[REDACTED]");
  });
});
