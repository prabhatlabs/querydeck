// Security middleware (spec §11): Host/Origin validation, body size limits, single-user auth gate.
import type { Context, Next } from "hono";
import { openDb, validateSession, parseSessionCookie } from "@dbhub/core";

export async function hostOriginGuard(c: Context, next: Next) {
  const host = c.req.header("host") ?? "";
  const origin = c.req.header("origin");
  const allowed = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
  if (!allowed.test(host)) return c.json({ error: "invalid_host" }, 403);
  if (origin && !allowed.test(new URL(origin).host)) return c.json({ error: "invalid_origin" }, 403);
  await next();
}

export async function bodyLimitGuard(c: Context, next: Next) {
  const len = Number(c.req.header("content-length") ?? 0);
  if (len > 1_000_000) return c.json({ error: "too_large" }, 413);
  await next();
}

// Single-user gate: every /api/* route except /api/auth/* requires a valid session cookie.
// /mcp is NOT behind this — agents use their own per-agent tokens.
export async function requireAuth(c: Context, next: Next) {
  const path = c.req.path;
  if (path.startsWith("/api/auth/")) return next();
  const db = openDb();
  const token = parseSessionCookie(c.req.header("cookie"));
  if (!validateSession(db, token)) return c.json({ error: "unauthorized" }, 401);
  await next();
}
