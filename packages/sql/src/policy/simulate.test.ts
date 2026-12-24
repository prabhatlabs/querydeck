import { describe, expect, test } from "bun:test";
import { DEFAULT_SQL_POLICY } from "@querydeck/types";
import { simulateSql } from "./simulate.js";

function policy(patch: (p: typeof DEFAULT_SQL_POLICY) => void = () => {}) {
  const p = structuredClone(DEFAULT_SQL_POLICY);
  patch(p);
  return p;
}

function grant(ops: string[], scopes: Array<Record<string, string>> = []) {
  return [
    {
      id: "g1",
      agent_id: "agent",
      workspace_id: "ws",
      ops_json: JSON.stringify(ops),
      scopes_json: JSON.stringify(scopes),
      granted_by: "agent",
      granted_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      revoked_at: null,
    },
  ];
}

describe("SQL policy simulator parity", () => {
  test("enforces object allow/deny controls like the runtime guard", () => {
    const p = policy((x) => {
      x.controls.objects.tablesDeny = ["users"];
    });
    const r = simulateSql(p, "SELECT id FROM public.users WHERE id = 1");
    expect(r.allowed).toBe(false);
    expect(r.rule).toBe("OBJECT_DENIED");
    expect(r.decisions[0]?.rule).toBe("OBJECT_DENIED");
  });

  test("enforces full-scan, cross-schema and introspection tiers", () => {
    const p = policy((x) => {
      x.operations.read = true;
    });
    expect(simulateSql(p, "SELECT id FROM public.users").rule).toBe("DANGEROUS_READ_DENIED");
    expect(simulateSql(p, "SELECT id FROM public.users WHERE id = 1").allowed).toBe(true);
    expect(
      simulateSql(p, "SELECT u.id FROM public.users u JOIN analytics.events e ON e.user_id = u.id WHERE u.id = 1")
        .rule,
    ).toBe("DANGEROUS_READ_DENIED");
    expect(simulateSql(p, "SHOW search_path").rule).toBe("INTROSPECTION_DENIED");
  });

  test("matches runtime statement/pagination checks and elevation grants", () => {
    const p = policy((x) => {
      x.controls.results.requirePagination = true;
    });
    expect(simulateSql(p, "SELECT id FROM public.users WHERE id = 1").rule).toBe("PAGINATION_REQUIRED");
    expect(simulateSql(p, "SELECT id FROM public.users WHERE id = 1 LIMIT 1").allowed).toBe(true);

    const elevated = policy((x) => {
      x.controls.dangerous.fullScan = false;
      x.elevated = { enabled: true, ttlSeconds: 60, ops: ["fullScan"], scopes: [] };
    });
    const r = simulateSql(elevated, "SELECT id FROM public.users", grant(["fullScan"]) as unknown as never);
    expect(r.allowed).toBe(true);
    expect(simulateSql(elevated, "SELECT FROM WHERE (").rule).toBe("PARSE_ERROR");
  });
});
