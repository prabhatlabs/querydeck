import { Hono } from "hono";
import {
  listWorkspacesHandler,
  getWorkspaceHandler,
  getWorkspaceConnectionHandler,
  createWorkspaceHandler,
  updateWorkspaceHandler,
  deleteWorkspaceHandler,
  duplicateWorkspaceHandler,
  testWorkspaceHandler,
  testNewWorkspaceHandler,
  pingWorkspaceHandler,
} from "../controllers/workspaces.controller.js";

export const workspacesRoute = new Hono();

workspacesRoute.get("/workspaces", listWorkspacesHandler);
workspacesRoute.get("/workspaces/:id/connection", getWorkspaceConnectionHandler);
workspacesRoute.get("/workspaces/:id", getWorkspaceHandler);
workspacesRoute.post("/workspaces", createWorkspaceHandler);
workspacesRoute.post("/workspaces/test", testNewWorkspaceHandler);
workspacesRoute.put("/workspaces/:id", updateWorkspaceHandler);
workspacesRoute.delete("/workspaces/:id", deleteWorkspaceHandler);
workspacesRoute.post("/workspaces/:id/duplicate", duplicateWorkspaceHandler);
workspacesRoute.post("/workspaces/:id/test", testWorkspaceHandler);
workspacesRoute.post("/workspaces/:id/ping", pingWorkspaceHandler);
