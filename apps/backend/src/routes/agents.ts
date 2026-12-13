import { Hono } from "hono";
import {
  listAgentsHandler,
  createAgentHandler,
  revokeAgentHandler,
  reactivateAgentHandler,
  deleteAgentHandler,
  setBindingHandler,
  getPermissionsHandler,
  setPolicyHandler,
} from "../controllers/agents.controller.js";

export const agentsRoute = new Hono();

agentsRoute.get("/agents", listAgentsHandler);
agentsRoute.post("/agents", createAgentHandler);
agentsRoute.post("/agents/:id/revoke", revokeAgentHandler);
agentsRoute.post("/agents/:id/reactivate", reactivateAgentHandler);
agentsRoute.delete("/agents/:id", deleteAgentHandler);
agentsRoute.put("/agents/:id/binding", setBindingHandler);
agentsRoute.get("/agents/:id/permissions", getPermissionsHandler);
agentsRoute.put("/agents/:id/policies/:workspaceId", setPolicyHandler);
