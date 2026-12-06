import { Hono } from "hono";
import {
  listAgentsHandler,
  createAgentHandler,
  revokeAgentHandler,
  setBindingHandler,
  getPermissionsHandler,
  setPolicyHandler,
} from "../controllers/agents.controller.js";

export const agentsRoute = new Hono();

agentsRoute.get("/agents", listAgentsHandler);
agentsRoute.post("/agents", createAgentHandler);
agentsRoute.post("/agents/:id/revoke", revokeAgentHandler);
agentsRoute.put("/agents/:id/binding", setBindingHandler);
agentsRoute.get("/agents/:id/permissions", getPermissionsHandler);
agentsRoute.put("/agents/:id/policies/:workspaceId", setPolicyHandler);
