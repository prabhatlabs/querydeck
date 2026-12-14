import { Hono } from "hono";
import { listGrantsHandler, revokeGrantHandler } from "../controllers/grants.controller.js";

export const grantsRoute = new Hono();

grantsRoute.get("/grants", listGrantsHandler);
grantsRoute.post("/grants/:id/revoke", revokeGrantHandler);
