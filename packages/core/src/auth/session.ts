import { randomBytes } from "node:crypto";
import type { Db } from "../db/client.js";
import { sha256Hex } from "../crypto/hash.js";
import { ensureDefaultUser } from "./user.js";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function hashSessionToken(token: string): string {
  return sha256Hex(token);
}

export function createSession(db: Db): { token: string; expiresAt: string } {
  ensureDefaultUser(db);
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_TTL_MS);
  db.prepare(`DELETE FROM auth_sessions WHERE expires_at < ?`).run(new Date().toISOString());
  db.prepare(`INSERT INTO auth_sessions (token_hash, expires_at) VALUES (?, ?)`).run(
    hashSessionToken(token),
    expires.toISOString(),
  );
  return { token, expiresAt: expires.toISOString() };
}

export function validateSession(db: Db, token: string | null | undefined): boolean {
  if (!token) return false;
  const row = db
    .prepare(`SELECT expires_at FROM auth_sessions WHERE token_hash = ?`)
    .get(hashSessionToken(token)) as any;
  if (!row) return false;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare(`DELETE FROM auth_sessions WHERE token_hash = ?`).run(hashSessionToken(token));
    return false;
  }
  return true;
}

export function destroySession(db: Db, token: string | null | undefined) {
  if (!token) return;
  db.prepare(`DELETE FROM auth_sessions WHERE token_hash = ?`).run(hashSessionToken(token));
}

/** Revoke every session except the caller's (password change hygiene). */
export function destroyOtherSessions(db: Db, keepToken: string | null | undefined) {
  if (keepToken) {
    db.prepare(`DELETE FROM auth_sessions WHERE token_hash != ?`).run(hashSessionToken(keepToken));
  } else {
    db.exec(`DELETE FROM auth_sessions`);
  }
}

export function parseSessionCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [k, v] = part.trim().split("=");
    if (k === "querydeck_session" && v) return decodeURIComponent(v);
  }
  return null;
}
