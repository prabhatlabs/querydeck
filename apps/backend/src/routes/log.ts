import { Hono } from "hono";
import { listLogHandler, purgeLogHandler } from "../controllers/log.controller.js";

export const logRoute = new Hono();

logRoute.get("/log", listLogHandler);
logRoute.post("/log/purge", purgeLogHandler);
