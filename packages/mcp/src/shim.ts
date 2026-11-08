// Stdio shim — finds/starts backend, then serves MCP over stdio (spec §5).
// Agent token comes from DBHUB_AGENT_TOKEN / DBHUB_TOKEN (client config). Fail closed.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { openDb, resolveAgent, logQuery } from "@dbhub/core";
import { makeMcpServer } from "./server-common.js";

const APP_DIR = join(homedir(), ".dbhub");
const STATE_FILE = join(APP_DIR, "state.json");
const DEFAULT_PORT = Number(process.env.DBHUB_PORT ?? 3101);

interface State { port: number; pid: number; version: string; started_at: string }

async function health(port: number): Promise<boolean> {
  try { const r = await fetch(`http://127.0.0.1:${port}/health`); return r.ok; } catch { return false; }
}

async function ensureBackend(): Promise<{ port: number; started: boolean }> {
  if (existsSync(STATE_FILE)) {
    try {
      const s = JSON.parse(readFileSync(STATE_FILE, "utf8")) as State;
      if (await health(s.port)) return { port: s.port, started: false };
      unlinkSync(STATE_FILE);
    } catch { try { unlinkSync(STATE_FILE); } catch {} }
  }
  mkdirSync(APP_DIR, { recursive: true, mode: 0o700 });
  const child = spawn("bun", ["run", "apps/backend/src/index.ts"], {
    detached: true, stdio: "ignore",
    env: { ...process.env, DBHUB_HEADLESS: "1", DBHUB_PORT: String(DEFAULT_PORT) },
    cwd: process.cwd(),
  });
  child.unref();
  writeFileSync(STATE_FILE, JSON.stringify({ port: DEFAULT_PORT, pid: child.pid ?? 0, version: "1.0.0", started_at: new Date().toISOString() } satisfies State), { mode: 0o600 });
  for (let i = 0; i < 50; i++) {
    if (await health(DEFAULT_PORT)) return { port: DEFAULT_PORT, started: true };
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`DBHub backend did not become ready on port ${DEFAULT_PORT}. Please start DBHub manually (e.g. "bun run dev"), then retry.`);
}

export async function runShim() {
  await ensureBackend();
  const db = openDb();
  const token = process.env.DBHUB_AGENT_TOKEN ?? process.env.DBHUB_TOKEN;
  const agent = resolveAgent(db, token);
  if (!agent) {
    logQuery(db, { actor_type: "agent", actor_id: "unknown", workspace_id: null, operation: "mcp:stdio_auth", policy_decision: "blocked", status: "blocked", summary: "missing_or_invalid_token — set DBHUB_AGENT_TOKEN from the agent profile" });
    console.error("DBHub MCP: missing or invalid agent token. Set DBHUB_AGENT_TOKEN to a profile token issued in the DBHub UI (Agents tab).");
    process.exit(1);
  }
  const server = makeMcpServer(agent);
  await server.connect(new StdioServerTransport());
  logQuery(db, { actor_type: "agent", actor_id: agent.id, workspace_id: null, operation: "mcp:stdio_connect", policy_decision: "n/a", status: "success", summary: `stdio session (${agent.workspaceIds.length} workspaces bound)` });
}

runShim().catch((e) => { console.error(String(e)); process.exit(1); });
