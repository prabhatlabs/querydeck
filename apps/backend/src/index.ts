// DBHub backend — Hono on 127.0.0.1. Serves API + MCP + prebuilt web UI (spec §4, §5.2, §11).
// Routes are mounted from routes/*; controllers live in controllers/*. Keep index lean.
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { openDb, logQuery, serverAddress } from "@dbhub/core";
import { hostOriginGuard, bodyLimitGuard, requireAuth } from "./middleware.js";
import { authRoute } from "./routes/auth.js";
import { settingsRoute } from "./routes/settings.js";
import { workspacesRoute } from "./routes/workspaces.js";
import { sqlRoute } from "./routes/sql.js";
import { mongoRoute } from "./routes/mongo.js";
import { agentsRoute } from "./routes/agents.js";
import { logRoute } from "./routes/log.js";
import { mcpRoute } from "./routes/mcp.js";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const { host: HOST, port: PORT } = serverAddress();

// The MongoDB driver emits noisy "connection <monitor> to ... closed" messages when an
// idle monitor connection is torn down by the server. These are harmless and do not
// affect operations, so suppress them instead of printing unhandled errors.
function isMonitorClosedNoise(reason: unknown): boolean {
  return /connection <monitor> to .* closed/i.test(String(reason ?? ""));
}
process.on("unhandledRejection", (reason) => {
  if (isMonitorClosedNoise(reason)) return;
  console.error("[dbhub] unhandled rejection:", reason);
});
process.on("uncaughtException", (err) => {
  if (isMonitorClosedNoise(err)) return;
  console.error("[dbhub] uncaught exception:", err && (err as Error).stack ? (err as Error).stack : err);
});
const db = openDb();
const app = new Hono();

app.get("/health", (c) => c.json({ ok: true, service: "dbhub", version: "1.0.0", pid: process.pid, address: `${HOST}:${PORT}` }));

app.use("*", hostOriginGuard);
app.use("/api/*", bodyLimitGuard);
app.use("/api/*", requireAuth); // /api/auth/* exempted inside requireAuth

app.route("/api", authRoute);
app.route("/api", settingsRoute);
app.route("/api", workspacesRoute);
app.route("/api", sqlRoute);
app.route("/api", mongoRoute);
app.route("/api", agentsRoute);
app.route("/api", logRoute);
app.route("/", mcpRoute); // /mcp + /mcp-health

// SPA fallback: in production serve the Vite build; in dev, Vite proxies /api → here.
app.get("/api/spike/ping", (c) => c.json({ pong: true, note: "v1.0.0" }));

app.onError((err, c) => {
  console.error("[dbhub] unhandled error:", err && (err as Error).stack ? (err as Error).stack : err);
  logQuery(db, { duration_ms: null, actor_type: "system", actor_id: "dbhub", workspace_id: null, operation: `server_error: ${String(err?.message ?? err).slice(0, 200)}`, policy_decision: "n/a", status: "failure", summary: null });
  return c.json({ error: "internal", message: String(err?.message ?? err) }, 500);
});

const WEB_DIST = process.env.DBHUB_WEB_DIST ?? join(process.cwd(), "apps/web/dist");
if (existsSync(join(WEB_DIST, "index.html"))) {
  app.get("/", async (c) => c.html(await readFile(join(WEB_DIST, "index.html"), "utf8")));
  console.log(JSON.stringify({ msg: "web_dist_mounted", dist: WEB_DIST }));
}

console.log(JSON.stringify({ msg: "dbhub_listening", host: HOST, port: PORT, pid: process.pid }));
serve({ fetch: app.fetch, port: PORT, hostname: HOST });
