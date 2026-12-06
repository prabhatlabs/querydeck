import { Hono } from "hono";
import { listPolicyVersionsHandler, simulateHandler } from "../controllers/policy.controller.js";

export const policyRoute = new Hono();

policyRoute.get("/agents/:id/policies/:workspaceId/versions", listPolicyVersionsHandler);
policyRoute.post("/policies/simulate", simulateHandler);
