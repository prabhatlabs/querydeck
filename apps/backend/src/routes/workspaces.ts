import { Hono } from "hono";
import { listWorkspacesHandler, getWorkspaceHandler, createWorkspaceHandler, updateWorkspaceHandler, deleteWorkspaceHandler, testWorkspaceHandler } from "../controllers/workspaces.controller.js";

export const workspacesRoute = new Hono();

workspacesRoute.get("/workspaces", listWorkspacesHandler);
workspacesRoute.get("/workspaces/:id", getWorkspaceHandler);
workspacesRoute.post("/workspaces", createWorkspaceHandler);
workspacesRoute.put("/workspaces/:id", updateWorkspaceHandler);
workspacesRoute.delete("/workspaces/:id", deleteWorkspaceHandler);
workspacesRoute.post("/workspaces/:id/test", testWorkspaceHandler);
