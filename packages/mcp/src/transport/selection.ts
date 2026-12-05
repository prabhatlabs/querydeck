// Pure transport helpers (no DB access) — safe to unit-test and import from both the
// HTTP controller and the stdio shim. Keeping this separate from common.ts avoids the
// module-load `openDb()` side effect in tool context.
import type { IncomingHttpHeaders } from "node:http";
import type { AgentWorkspace } from "@querydeck/types";

export type HeaderSource = Headers | IncomingHttpHeaders;

/** Read the agent token from `x-querydeck-token` or a `Bearer` Authorization header. */
export function extractToken(req: { headers?: HeaderSource }): string | null {
  const headers = req.headers;
  if (!headers) return null;
  const get = (name: string): string | null => {
    if (typeof (headers as Headers).get === "function") return (headers as Headers).get(name);
    const v = (headers as IncomingHttpHeaders)[name];
    if (typeof v === "string") return v;
    if (Array.isArray(v)) return v[0] ?? null;
    return null;
  };
  const direct = get("x-querydeck-token");
  if (direct) return direct;
  const auth = get("authorization");
  if (auth && /^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, "").trim() || null;
  return null;
}

/** Which engine tool groups an agent may see. Visibility is not authorization — services re-check. */
export function toolGroups(workspaces: AgentWorkspace[]): { sql: boolean; mongo: boolean } {
  return {
    sql: workspaces.some((w) => w.engine === "postgres"),
    mongo: workspaces.some((w) => w.engine === "mongodb"),
  };
}
