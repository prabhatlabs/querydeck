// Stdio MCP shim (spec §5): finds or auto-starts the backend, then FORWARDS JSON-RPC
// between stdio and the backend's /mcp endpoint — a thin client, one policy surface
// (the old shim ran the full server in-process against SQLite directly).
// Agent token comes from QUERYDECK_AGENT_TOKEN / QUERYDECK_TOKEN (client config). Fail closed.
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  openSync,
  writeSync,
  closeSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { VERSION } from "@querydeck/core";

const APP_DIR = join(homedir(), ".querydeck");
const STATE_FILE = join(APP_DIR, "state.json");
const LOCK_FILE = join(APP_DIR, "backend.lock");
const DEFAULT_PORT = Number(process.env.QUERYDECK_PORT ?? 3101);
// Resolve the backend entry relative to THIS file — MCP clients launch the shim from
// arbitrary working directories, so process.cwd() is not the repo root.
const REPO_ROOT = resolve(import.meta.dirname, "../../../..");
const BACKEND_ENTRY = process.env.QUERYDECK_BACKEND_ENTRY ?? join(REPO_ROOT, "apps/backend/src/index.ts");

interface State {
  port: number;
  pid: number;
  version: string;
  started_at: string;
}

async function health(port: number): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/health`);
    return r.ok;
  } catch {
    return false;
  }
}

function processAlive(pid: number): boolean {
  if (!Number.isFinite(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Atomic-ish single-instance lock (O_EXCL). A crashed shim's stale lock is reclaimed. */
function acquireLock(): boolean {
  try {
    const fd = openSync(LOCK_FILE, "wx", 0o600);
    writeSync(fd, String(process.pid));
    closeSync(fd);
    return true;
  } catch {
    try {
      const pid = Number(readFileSync(LOCK_FILE, "utf8").trim());
      if (!processAlive(pid)) {
        unlinkSync(LOCK_FILE);
        return acquireLock();
      }
    } catch {
      /* ignore unreadable lock */
    }
    return false;
  }
}

function releaseLock(): void {
  try {
    unlinkSync(LOCK_FILE);
  } catch {
    /* already gone */
  }
}

async function waitForHealthy(port: number, tries = 80): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (await health(port)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

/**
 * Only forward the config a headless backend needs. Inheriting the agent's full
 * environment would hand it arbitrary secrets (and a passphrase it should not see).
 */
function minimalEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    QUERYDECK_PORT: String(DEFAULT_PORT),
  };
  for (const key of ["QUERYDECK_DB_PATH", "QUERYDECK_WEB_DIST"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return env;
}

function readState(): State | null {
  try {
    return JSON.parse(readFileSync(STATE_FILE, "utf8")) as State;
  } catch {
    return null;
  }
}

async function ensureBackend(): Promise<number> {
  // 1. A running backend advertised by the state file.
  const state = readState();
  if (state && (await health(state.port))) return state.port;
  if (existsSync(STATE_FILE)) {
    try {
      unlinkSync(STATE_FILE);
    } catch {
      /* ignore */
    }
  }

  // 2. Single-instance: losers wait for the winner instead of spawning a second backend.
  if (!acquireLock()) {
    if (await waitForHealthy(DEFAULT_PORT)) return DEFAULT_PORT;
    throw new Error(
      `QueryDeck backend is starting on port ${DEFAULT_PORT} but did not become ready. Retry shortly, or start it manually with "bun run dev".`,
    );
  }

  try {
    // Another shim may have started it while we waited for the lock.
    const current = readState();
    if (current && (await health(current.port))) return current.port;

    if (!existsSync(BACKEND_ENTRY)) {
      throw new Error(
        `QueryDeck backend entry not found at ${BACKEND_ENTRY}. Start QueryDeck manually (e.g. "bun run dev"), then retry.`,
      );
    }
    mkdirSync(APP_DIR, { recursive: true, mode: 0o700 });
    const child = spawn("bun", ["run", BACKEND_ENTRY], {
      detached: true,
      stdio: "ignore",
      env: minimalEnv(),
      cwd: REPO_ROOT,
    });
    child.unref();
    writeFileSync(
      STATE_FILE,
      JSON.stringify({
        port: DEFAULT_PORT,
        pid: child.pid ?? 0,
        version: VERSION,
        started_at: new Date().toISOString(),
      } satisfies State),
      { mode: 0o600 },
    );
    if (await waitForHealthy(DEFAULT_PORT)) return DEFAULT_PORT;
    throw new Error(
      `QueryDeck backend did not become ready on port ${DEFAULT_PORT}. Start QueryDeck manually (e.g. "bun run dev"), then retry.`,
    );
  } finally {
    releaseLock();
  }
}

interface JsonRpcMessage {
  id?: string | number | null;
  method?: string;
}

/** Forward one stdio JSON-RPC message to /mcp and write the response back to stdout. */
async function forward(port: number, token: string, line: string): Promise<void> {
  let msg: JsonRpcMessage;
  try {
    msg = JSON.parse(line) as JsonRpcMessage;
  } catch {
    return; // ignore malformed lines
  }
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "x-querydeck-token": token,
    },
    body: line,
  });
  if (res.status === 202 || res.status === 204) return; // notification accepted — no response
  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 200);
    try {
      const body = JSON.parse(text) as { message?: string; error?: string };
      detail = body.message ?? body.error ?? detail;
    } catch {
      /* keep raw text */
    }
    if (res.status === 401) {
      console.error(
        "QueryDeck MCP: invalid or missing agent token. Set QUERYDECK_AGENT_TOKEN to a profile token issued in the QueryDeck UI (Agents tab).",
      );
    }
    if (msg.id !== undefined && msg.id !== null) {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32000, message: `QueryDeck backend (${res.status}): ${detail}` },
        }) + "\n",
      );
    }
    return;
  }
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("text/event-stream")) {
    for (const evt of text.split("\n\n")) {
      const data = evt
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim())
        .join("\n");
      if (data) process.stdout.write(data + "\n");
    }
  } else if (text.trim()) {
    process.stdout.write(text.trim() + "\n");
  }
}

export async function runShim(): Promise<void> {
  const token = process.env.QUERYDECK_AGENT_TOKEN ?? process.env.QUERYDECK_TOKEN;
  if (!token) {
    console.error(
      "QueryDeck MCP: missing agent token. Set QUERYDECK_AGENT_TOKEN to a profile token issued in the QueryDeck UI (Agents tab).",
    );
    process.exit(1);
  }
  const port = await ensureBackend();
  const rl = createInterface({ input: process.stdin, terminal: false });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    void forward(port, token, line).catch((e) => console.error(String(e)));
  });
  rl.on("close", () => process.exit(0));
}

runShim().catch((e) => {
  console.error(String(e));
  process.exit(1);
});
