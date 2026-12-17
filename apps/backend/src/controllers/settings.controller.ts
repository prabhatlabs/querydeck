// Settings controllers (spec §9.1). Encryption status + key rotation, app-wide UI
// preferences (palette + background effect), and log retention. The key itself is
// never returned; rotation re-encrypts every saved URI server-side (two-phase key
// file — see core rotateWorkspacePassphrase).
import type { Context } from "hono";
import {
  openDb,
  HUMAN_ACTOR,
  encryptionStatus,
  getLogRetention,
  getUiPreferences,
  rotateWorkspacePassphrase,
  setLogRetention,
  setUiPreferences,
  withQueryLog,
} from "@querydeck/core";
import { RotateEncryptionSchema, UpdateLogRetentionSchema, UpdateUiPreferencesSchema } from "@querydeck/types/zod";
import { parseBody } from "../http.js";

const db = openDb();

export function encryptionStatusHandler(c: Context) {
  return c.json(encryptionStatus());
}

export function uiPreferencesHandler(c: Context) {
  return c.json(getUiPreferences(db));
}

export async function updateUiPreferencesHandler(c: Context) {
  const prefs = await parseBody(c, UpdateUiPreferencesSchema);
  return c.json(setUiPreferences(db, prefs));
}

export function logRetentionHandler(c: Context) {
  return c.json({ retention: getLogRetention(db) });
}

export async function updateLogRetentionHandler(c: Context) {
  const { retention } = await parseBody(c, UpdateLogRetentionSchema);
  return c.json({ retention: setLogRetention(db, retention) });
}

export async function rotateEncryptionHandler(c: Context) {
  const { passphrase } = await parseBody(c, RotateEncryptionSchema);
  const res = await withQueryLog(
    db,
    { actor: HUMAN_ACTOR, workspaceId: null, operation: "rotate_encryption_key" },
    async () => rotateWorkspacePassphrase(db, passphrase),
    (r) => `${r.count} workspace(s) re-encrypted`,
  );
  return c.json({ ok: true, reencrypted: res.count });
}
