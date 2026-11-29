// Security middleware (spec §11): Host/Origin validation, streaming body size limits,
// single-user auth gate.
import type { Context, Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import { openDb, validateSession, parseSessionCookie } from "@querydeck/core";

export async function hostOriginGuard(c: Context, next: Next) {
  const host = c.req.header("host") ?? "";
  const origin = c.req.header("origin");
  const allowed = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
  if (!allowed.test(host)) return c.json({ error: "invalid_host", message: "invalid host" }, 403);
  if (origin) {
    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      return c.json({ error: "invalid_origin", message: "invalid origin" }, 403);
    }
    if (!allowed.test(originHost)) return c.json({ error: "invalid_origin", message: "invalid origin" }, 403);
  }
  await next();
}

// Streaming limit — covers chunked bodies too (the old guard trusted content-length)
// and is mounted on /mcp as well as /api.
export const bodyLimitGuard = bodyLimit({
  maxSize: 1_000_000,
  onError: (c) => c.json({ error: "too_large", message: "request body exceeds 1MB" }, 413),
});

// Single-user gate: every /api/* route except /api/auth/* requires a valid session cookie.
// /mcp is NOT behind this — agents use their own per-agent tokens.
export async function requireAuth(c: Context, next: Next) {
  const path = c.req.path;
  if (path.startsWith("/api/auth/")) return next();
  const db = openDb();
  const token = parseSessionCookie(c.req.header("cookie"));
  if (!validateSession(db, token)) return c.json({ error: "unauthorized", message: "sign in required" }, 401);
  await next();
}
