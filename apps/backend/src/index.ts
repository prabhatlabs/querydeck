// QueryDeck backend — Hono on 127.0.0.1. Serves API + MCP + prebuilt web UI (spec §4, §5.2, §11).
// Routes are mounted from routes/*; controllers live in controllers/*. Keep index lean.
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { cors } from "hono/cors";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { openDb, logQuery, serverAddress, isQueryDeckError, VERSION } from "@querydeck/core";
import { hostOriginGuard, bodyLimitGuard, requireAuth, isLocalOrigin } from "./middleware.js";
import { startRetentionSweep } from "./retention.js";
import { authRoute } from "./routes/auth.js";
import { settingsRoute } from "./routes/settings.js";
import { workspacesRoute } from "./routes/workspaces.js";
import { sqlRoute } from "./routes/sql.js";
import { mongoRoute } from "./routes/mongo.js";
import { agentsRoute } from "./routes/agents.js";
import { grantsRoute } from "./routes/grants.js";
import { viewsRoute } from "./routes/views.js";
import { schemaLayoutRoute } from "./routes/schema-layout.js";
import { savedQueriesRoute } from "./routes/saved-queries.js";
import { policyRoute } from "./routes/policy.js";
import { logRoute } from "./routes/log.js";
import { mcpRoute } from "./routes/mcp.js";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const { host: HOST, port: PORT } = serverAddress();

// The MongoDB driver emits noisy "connection <monitor> to ... closed" messages when an
// idle monitor connection is torn down by the server. These are harmless and do not
// affect operations, so suppress them instead of printing unhandled errors.
function isMonitorClosedNoise(reason: unknown): boolean {
  return /connection <monitor> to .* closed/i.test(String(reason ?? ""));
}
process.on("unhandledRejection", (reason) => {
  if (isMonitorClosedNoise(reason)) return;
  console.error("[querydeck] unhandled rejection:", reason);
});
process.on("uncaughtException", (err) => {
  if (isMonitorClosedNoise(err)) return;
  console.error("[querydeck] uncaught exception:", err instanceof Error ? err.stack : err);
});

const db = openDb();
const app = new Hono();

// Localhost-only CORS so a separately served UI (Vite dev/preview) can still call the API.
// The normal single-server and Vite-proxy paths are same-origin and need no CORS, but this
// keeps the trust boundary identical to hostOriginGuard.
app.use(
  "*",
  cors({
    origin: (origin) => (isLocalOrigin(origin) ? origin : null),
    credentials: true,
    allowMethods: ["GET", "HEAD", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "x-querydeck-token",
      "mcp-session-id",
      "mcp-protocol-version",
      "accept",
      "last-event-id",
    ],
    maxAge: 600,
  }),
);

app.get("/health", (c) =>
  c.json({
    ok: true,
    service: "querydeck",
    version: VERSION,
    pid: process.pid,
    address: `${HOST}:${PORT}`,
    mcp: { ok: true, endpoint: "/mcp", url: `http://${HOST}:${PORT}/mcp` },
  }),
);

app.use("*", hostOriginGuard);
app.use("/api/*", bodyLimitGuard);
app.use("/mcp", bodyLimitGuard);
app.use("/api/*", requireAuth); // /api/auth/* exempted inside requireAuth

app.route("/api", authRoute);
app.route("/api", settingsRoute);
app.route("/api", workspacesRoute);
app.route("/api", sqlRoute);
app.route("/api", mongoRoute);
app.route("/api", agentsRoute);
app.route("/api", grantsRoute);
app.route("/api", viewsRoute);
app.route("/api", schemaLayoutRoute);
app.route("/api", savedQueriesRoute);
app.route("/api", policyRoute);
app.route("/api", logRoute);
app.route("/", mcpRoute); // /mcp

// ONE error path: QueryDeckError carries code/status/issues (operation failures are already
// audited by withQueryLog). Unexpected errors are logged server-side with the stack and
// returned WITHOUT internal details.
app.onError((err, c) => {
  if (isQueryDeckError(err)) {
    return c.json(
      { error: err.code, message: err.message, ...(err.issues !== undefined ? { issues: err.issues } : {}) },
      err.status as ContentfulStatusCode,
    );
  }
  console.error("[querydeck] unhandled error:", err instanceof Error ? err.stack : err);
  logQuery(db, {
    duration_ms: null,
    actor_type: "system",
    actor_id: "querydeck",
    workspace_id: null,
    operation: `server_error: ${String(err instanceof Error ? err.message : err).slice(0, 200)}`,
    policy_decision: "n/a",
    status: "failure",
    summary: null,
  });
  return c.json({ error: "internal", message: "internal server error" }, 500);
});

// Prebuilt web UI: static assets + SPA deep-link fallback (spec §4.1). In dev, Vite
// serves the UI and proxies /api here. serveStatic rejects traversal and falls through
// to the SPA handler for client-side routes.
const WEB_DIST = process.env.QUERYDECK_WEB_DIST ?? fileURLToPath(new URL("../public", import.meta.url));
if (existsSync(join(WEB_DIST, "index.html"))) {
  app.use("/*", serveStatic({ root: WEB_DIST }));
  app.get("/*", async (c) => {
    const path = c.req.path;
    if (path.startsWith("/api/") || path === "/mcp") {
      return c.json({ error: "not_found", message: "not found" }, 404);
    }
    return c.html(await readFile(join(WEB_DIST, "index.html"), "utf8"));
  });
  console.log(JSON.stringify({ msg: "web_dist_mounted", dist: WEB_DIST }));
}

// Log retention (spec §9.3): sweep at startup and every 30 minutes using the saved setting.
startRetentionSweep(db);

console.log(JSON.stringify({ msg: "querydeck_listening", host: HOST, port: PORT, pid: process.pid }));
serve({ fetch: app.fetch, port: PORT, hostname: HOST });
