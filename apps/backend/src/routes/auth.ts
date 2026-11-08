// Single-user auth endpoints (public: status + login; auth'd: me, change-password, logout).
// Default password admin@123 until first change; mustChange flag drives the UI hint.
import { Hono } from "hono";
import { LoginSchema, ChangePasswordSchema } from "@dbhub/types/zod";
import {
  openDb, logQuery,
  ensureDefaultUser, getUser, checkLogin, changePassword,
  createSession, validateSession, destroySession, parseSessionCookie, DEFAULT_PASSWORD,
} from "@dbhub/core";

const db = openDb();
ensureDefaultUser(db);

export const authRoute = new Hono();

function sessionCookie(token: string, expiresAt: string) {
  const maxAge = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
  return `dbhub_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}`;
}

// Public: whether the default password is still active (drives "show default" hint on login page).
authRoute.get("/auth/status", (c) => {
  const u = getUser(db);
  return c.json({ mustChange: !!u?.must_change, initialPassword: u?.must_change ? DEFAULT_PASSWORD : null });
});

authRoute.post("/auth/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid" }, 400);

  if (!checkLogin(db, parsed.data.password)) {
    logQuery(db, { workspace_id: null, actor_type: "human", actor_id: "local", operation: "login_failed", policy_decision: "blocked", status: "blocked", summary: "wrong password" });
    return c.json({ error: "invalid_password" }, 401);
  }
  db.prepare(`UPDATE app_user SET last_login = CURRENT_TIMESTAMP WHERE id = 1`).run();
  const { token, expiresAt } = createSession(db);
  const u = getUser(db)!;
  logQuery(db, { workspace_id: null, actor_type: "human", actor_id: "local", operation: "login", policy_decision: "n/a", status: "success", summary: "session created" });
  c.header("Set-Cookie", sessionCookie(token, expiresAt));
  return c.json({ ok: true, mustChange: !!u.must_change });
});

authRoute.get("/auth/me", (c) => {
  const token = parseSessionCookie(c.req.header("cookie"));
  if (!validateSession(db, token)) return c.json({ error: "unauthorized" }, 401);
  const u = getUser(db)!;
  return c.json({ ok: true, mustChange: !!u.must_change });
});

authRoute.post("/auth/change-password", async (c) => {
  const token = parseSessionCookie(c.req.header("cookie"));
  if (!validateSession(db, token)) return c.json({ error: "unauthorized" }, 401);
  const body = await c.req.json().catch(() => null);
  const parsed = ChangePasswordSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);
  const res = changePassword(db, parsed.data.currentPassword, parsed.data.newPassword);
  if (!res.ok) return c.json({ error: res.error }, 400);
  logQuery(db, { workspace_id: null, actor_type: "human", actor_id: "local", operation: "change_password", policy_decision: "n/a", status: "success", summary: "password changed" });
  // Keep the current session; future logins use the new password.
  const u = getUser(db)!;
  return c.json({ ok: true, mustChange: !!u.must_change });
});

authRoute.post("/auth/logout", (c) => {
  const token = parseSessionCookie(c.req.header("cookie"));
  destroySession(db, token);
  c.header("Set-Cookie", "dbhub_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0");
  return c.json({ ok: true });
});
