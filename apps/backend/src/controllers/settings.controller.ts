// Settings controllers (spec §9.1). Encryption status + key rotation. The key itself
// is never returned; rotation re-encrypts every saved URI server-side (two-phase key
// file — see core rotateWorkspacePassphrase).
import type { Context } from "hono";
import { openDb, HUMAN_ACTOR, encryptionStatus, rotateWorkspacePassphrase, withQueryLog } from "@querydeck/core";
import { RotateEncryptionSchema } from "@querydeck/types/zod";
import { parseBody } from "../http.js";

const db = openDb();

export function encryptionStatusHandler(c: Context) {
  return c.json(encryptionStatus());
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
