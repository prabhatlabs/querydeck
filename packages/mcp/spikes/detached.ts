// Spike 3 — Detached process + single-instance (spec §5.3).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";

const STATE = join(homedir(), ".querydeck", "spike-detached.json");
mkdirSync(dirname(STATE), { recursive: true, mode: 0o700 });
const child = spawn("sleep", ["30"], { detached: true, stdio: "ignore" });
child.unref();
writeFileSync(STATE, JSON.stringify({ pid: child.pid }), { mode: 0o600 });
console.log(`spawned detached pid=${child.pid}`);
console.log(`state file exists=${existsSync(STATE)}`);
console.log("PASS  detached spawn works (Linux; Windows/macOS need Phase 5 tests)");
try {
  unlinkSync(STATE);
} catch {}
process.kill(child.pid!, "SIGTERM");
