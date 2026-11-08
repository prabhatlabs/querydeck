import { Hono } from "hono";
import { listLogHandler } from "../controllers/log.controller.js";

export const logRoute = new Hono();

logRoute.get("/log", listLogHandler);
