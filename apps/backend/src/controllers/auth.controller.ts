// Single-user auth controllers (spec §11). Public: status + login; auth'd: me,
// change-password, logout. Default password until first change; mustChange drives the
// forced-change dialog in the UI. Login is rate-limited; changing the password revokes
// every other session.
import type { Context } from "hono";
import {
  openDb,
  logQuery,
  HUMAN_ACTOR,
  QueryDeckError,
  checkRateLimit,
  ensureDefaultUser,
  getUser,
  checkLogin,
  changePassword,
  createSession,
  validateSession,
  destroySession,
  parseSessionCookie,
  DEFAULT_PASSWORD,
} from "@querydeck/core";
import { LoginSchema, ChangePasswordSchema } from "@querydeck/types/zod";
import { parseBody } from "../http.js";

const db = openDb();
ensureDefaultUser(db);

function sessionCookie(token: string, expiresAt: string): string {
  const maxAge = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
  return `querydeck_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}`;
}

function requireSession(c: Context): string | null {
  const token = parseSessionCookie(c.req.header("cookie"));
  if (!validateSession(db, token)) throw new QueryDeckError("sign in required", "UNAUTHORIZED", 401);
  return token;
}

// Public: whether the default password is still active (drives the login-page hint).
export function authStatusHandler(c: Context) {
  const u = getUser(db);
  return c.json({ mustChange: !!u?.must_change, initialPassword: u?.must_change ? DEFAULT_PASSWORD : null });
}

export async function loginHandler(c: Context) {
  const { password } = await parseBody(c, LoginSchema);
  if (!checkRateLimit("human:login", 10)) {
    logQuery(db, {
      actor_type: "human",
      actor_id: HUMAN_ACTOR.id,
      workspace_id: null,
      operation: "login",
      policy_decision: "blocked",
      status: "blocked",
      summary: "rate limited",
    });
    throw new QueryDeckError("too many login attempts — retry in a minute", "RATE_LIMITED", 429);
  }
  if (!checkLogin(db, password)) {
    logQuery(db, {
      actor_type: "human",
      actor_id: HUMAN_ACTOR.id,
      workspace_id: null,
      operation: "login_failed",
      policy_decision: "blocked",
      status: "blocked",
      summary: "wrong password",
    });
    throw new QueryDeckError("invalid_password", "INVALID_PASSWORD", 401);
  }
  db.prepare(`UPDATE app_user SET last_login = CURRENT_TIMESTAMP WHERE id = 1`).run();
  const { token, expiresAt } = createSession(db);
  const u = getUser(db)!;
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: null,
    operation: "login",
    policy_decision: "n/a",
    status: "success",
    summary: "session created",
  });
  c.header("Set-Cookie", sessionCookie(token, expiresAt));
  return c.json({ ok: true, mustChange: !!u.must_change });
}

export function meHandler(c: Context) {
  requireSession(c);
  const u = getUser(db)!;
  return c.json({ ok: true, mustChange: !!u.must_change });
}

export async function changePasswordHandler(c: Context) {
  const token = requireSession(c);
  const input = await parseBody(c, ChangePasswordSchema);
  const res = changePassword(db, input.currentPassword, input.newPassword, token);
  if (!res.ok) throw new QueryDeckError(res.error ?? "change failed", "CHANGE_PASSWORD_FAILED", 400);
  logQuery(db, {
    actor_type: "human",
    actor_id: HUMAN_ACTOR.id,
    workspace_id: null,
    operation: "change_password",
    policy_decision: "n/a",
    status: "success",
    summary: "password changed; other sessions revoked",
  });
  return c.json({ ok: true, mustChange: false });
}

export function logoutHandler(c: Context) {
  const token = parseSessionCookie(c.req.header("cookie"));
  destroySession(db, token);
  c.header("Set-Cookie", "querydeck_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0");
  return c.json({ ok: true });
}
