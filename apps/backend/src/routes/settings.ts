// Settings endpoints (auth-gated via requireAuth). Encryption status + key rotation.
// The key itself is never returned; rotation re-encrypts every saved connection URI server-side.
import { Hono } from "hono";
import { RotateEncryptionSchema } from "@dbhub/types/zod";
import { openDb, logQuery, encryptionStatus, rotateWorkspacePassphrase } from "@dbhub/core";

const db = openDb();

export const settingsRoute = new Hono();

settingsRoute.get("/settings/encryption", (c) => {
  return c.json(encryptionStatus());
});

settingsRoute.post("/settings/encryption/rotate", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = RotateEncryptionSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);
  if (encryptionStatus().source === "env") {
    return c.json({ error: "env_managed", message: "Encryption key is managed by DBHUB_PASSPHRASE — unset the env var to manage it here." }, 409);
  }
  try {
    const res = rotateWorkspacePassphrase(db, parsed.data.passphrase);
    logQuery(db, { workspace_id: null, actor_type: "human", actor_id: "local", operation: "rotate_encryption_key", policy_decision: "n/a", status: "success", summary: `${res.count} workspace(s) re-encrypted` });
    return c.json({ ok: true, reencrypted: res.count });
  } catch (err) {
    logQuery(db, { workspace_id: null, actor_type: "human", actor_id: "local", operation: "rotate_encryption_key", policy_decision: "n/a", status: "failure", summary: String((err as Error).message ?? err).slice(0, 200) });
    return c.json({ error: "rotate_failed", message: String((err as Error).message ?? err) }, 500);
  }
});
