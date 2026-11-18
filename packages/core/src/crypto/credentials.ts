// Spike 6 — Credential encryption (spec §9.1, §11). Passphrase-derived key (scrypt) + AES-256-GCM.
// Key stored outside SQLite (DBHUB_PASSPHRASE env override, else app-managed ~/.dbhub/key.json —
// see crypto/localKey.ts). OS keychain can swap in later.
import { randomBytes, scryptSync, createCipheriv, createDecipheriv } from "node:crypto";

const ALG = "aes-256-gcm";
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;

export function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
}

export function encryptSecret(plaintext: string, passphrase: string): string {
  const salt = randomBytes(SALT_LEN);
  const iv = randomBytes(IV_LEN);
  const key = deriveKey(passphrase, salt);
  const cipher = createCipheriv(ALG, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const blob = Buffer.concat([salt, iv, tag, encrypted]);
  return blob.toString("base64");
}

export function decryptSecret(blobB64: string, passphrase: string): string {
  const blob = Buffer.from(blobB64, "base64");
  const salt = blob.subarray(0, SALT_LEN);
  const iv = blob.subarray(SALT_LEN, SALT_LEN + IV_LEN);
  const tag = blob.subarray(SALT_LEN + IV_LEN, SALT_LEN + IV_LEN + TAG_LEN);
  const encrypted = blob.subarray(SALT_LEN + IV_LEN + TAG_LEN);
  const key = deriveKey(passphrase, salt);
  const decipher = createDecipheriv(ALG, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

export function getPassphraseFromEnv(): string {
  const p = process.env.DBHUB_PASSPHRASE;
  if (!p) throw new Error("DBHUB_PASSPHRASE not set — credentials locked. Open DBHub to unlock.");
  return p;
}
