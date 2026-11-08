import type { openDb } from "../db/client.js";
import { hashPassword, verifyPassword } from "./password.js";

export const DEFAULT_PASSWORD = "admin@123";

export interface AppUser {
  id: number;
  password_hash: string;
  must_change: number;
  created_at: string;
  last_login: string | null;
}

export function ensureDefaultUser(db: ReturnType<typeof openDb>) {
  const u = db.prepare(`SELECT * FROM app_user WHERE id = 1`).get() as AppUser | undefined;
  if (!u) {
    db.prepare(`INSERT INTO app_user (id, password_hash, must_change) VALUES (1, ?, 1)`).run(hashPassword(DEFAULT_PASSWORD));
  }
}

export function getUser(db: ReturnType<typeof openDb>): AppUser | null {
  return (db.prepare(`SELECT * FROM app_user WHERE id = 1`).get() as AppUser | undefined) ?? null;
}

export function checkLogin(db: ReturnType<typeof openDb>, password: string): boolean {
  ensureDefaultUser(db);
  const u = getUser(db);
  if (!u) return false;
  return verifyPassword(password, u.password_hash);
}

export function changePassword(db: ReturnType<typeof openDb>, current: string, next: string): { ok: boolean; error?: string } {
  ensureDefaultUser(db);
  const u = getUser(db);
  if (!u) return { ok: false, error: "user_not_found" };
  if (!verifyPassword(current, u.password_hash)) return { ok: false, error: "current_password_incorrect" };
  if (next.length < 8) return { ok: false, error: "password must be at least 8 characters" };
  if (next === current) return { ok: false, error: "new password must differ from current" };
  db.prepare(`UPDATE app_user SET password_hash = ?, must_change = 0 WHERE id = 1`).run(hashPassword(next));
  return { ok: true };
}
