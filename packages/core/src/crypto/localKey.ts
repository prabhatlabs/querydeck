// App-managed encryption key (spec §9.1). QueryDeck is a local single-user app, so the user
// never configures env files: on first use we generate a random passphrase and store it in
// ~/.querydeck/key.json (0600, outside SQLite). QUERYDECK_PASSPHRASE env still overrides for
// power users / CI. Key is shared by every process (backend, MCP stdio/http) via the file.
//
// Rotation safety: while a rotation is in flight the file keeps `previous_passphrase`
// so readers can still decrypt old ciphertexts; it is cleared only after the DB
// transaction commits (see workspaces/service.ts rotateWorkspacePassphrase).
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

/** Legacy Phase-1 fallback, only used when the key file cannot be created. */
export const DEV_PASSPHRASE = "querydeck-dev-passphrase-change-me";

const KEY_PATH = process.env.QUERYDECK_KEY_PATH ?? join(homedir(), ".querydeck", "key.json");

type KeyFile = { v: 1; passphrase: string; previous_passphrase?: string; created_at: string; updated_at?: string };

function readKeyFile(): KeyFile | null {
  try {
    if (!existsSync(KEY_PATH)) return null;
    const parsed = JSON.parse(readFileSync(KEY_PATH, "utf8")) as KeyFile;
    return typeof parsed?.passphrase === "string" && parsed.passphrase.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/** Atomic write (tmp + rename) so a crash never leaves a half-written key file. */
function writeKeyFile(passphrase: string, previous?: KeyFile | null, previousPassphrase?: string): KeyFile {
  mkdirSync(dirname(KEY_PATH), { recursive: true, mode: 0o700 });
  const file: KeyFile = {
    v: 1,
    passphrase,
    previous_passphrase: previousPassphrase,
    created_at: previous?.created_at ?? new Date().toISOString(),
    updated_at: previous ? new Date().toISOString() : undefined,
  };
  const tmp = `${KEY_PATH}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(file, null, 2), { mode: 0o600 });
  renameSync(tmp, KEY_PATH);
  return file;
}

/**
 * Load the app-managed passphrase, generating one on first use.
 * Returns null only when the key file cannot be read or created (caller decides fallback).
 */
export function loadOrCreateLocalPassphrase(): string | null {
  try {
    const existing = readKeyFile();
    if (existing) return existing.passphrase;
    const passphrase = randomBytes(32).toString("base64");
    writeKeyFile(passphrase);
    console.log(JSON.stringify({ msg: "encryption_key_created", path: KEY_PATH }));
    return passphrase;
  } catch {
    return null;
  }
}

/** Passphrase for workspace credential encryption: env override → app-managed key file → dev fallback. */
export function resolvePassphrase(): string {
  const p = process.env.QUERYDECK_PASSPHRASE;
  if (p) return p;
  const local = loadOrCreateLocalPassphrase();
  if (local) return local;
  console.warn(
    JSON.stringify({
      warn: "QUERYDECK_PASSPHRASE not set and key file unavailable — using dev passphrase for workspace encryption. Set QUERYDECK_PASSPHRASE in production.",
    }),
  );
  return DEV_PASSPHRASE;
}

/** Previous passphrase retained during rotation (null when env-managed or none retained). */
export function readPreviousPassphrase(): string | null {
  if (process.env.QUERYDECK_PASSPHRASE) return null;
  return readKeyFile()?.previous_passphrase ?? null;
}

/** Where the encryption key currently lives (for the Settings page; never returns the key). */
export function encryptionStatus(): {
  source: "env" | "local-key" | "dev-fallback";
  createdAt: string | null;
  updatedAt: string | null;
  keyPath: string;
} {
  if (process.env.QUERYDECK_PASSPHRASE) return { source: "env", createdAt: null, updatedAt: null, keyPath: KEY_PATH };
  const file = readKeyFile();
  if (file)
    return { source: "local-key", createdAt: file.created_at, updatedAt: file.updated_at ?? null, keyPath: KEY_PATH };
  return { source: "dev-fallback", createdAt: null, updatedAt: null, keyPath: KEY_PATH };
}

/** Rewrite the key file (Settings → rotation). Preserves created_at; optionally retains the previous passphrase. */
export function saveLocalPassphrase(passphrase: string, previousPassphrase?: string): void {
  writeKeyFile(passphrase, readKeyFile(), previousPassphrase);
}
