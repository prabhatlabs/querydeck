import { Hono } from "hono";
import {
  approveApprovalHandler,
  denyApprovalHandler,
  getApprovalHandler,
  grantElevationHandler,
  listApprovalsHandler,
  listGrantsHandler,
  revokeGrantHandler,
} from "../controllers/approvals.controller.js";

export const approvalsRoute = new Hono();

approvalsRoute.get("/approvals", listApprovalsHandler);
approvalsRoute.get("/approvals/:id", getApprovalHandler);
approvalsRoute.post("/approvals/:id/approve", approveApprovalHandler);
approvalsRoute.post("/approvals/:id/deny", denyApprovalHandler);
approvalsRoute.post("/agents/:id/elevation", grantElevationHandler);
approvalsRoute.get("/grants", listGrantsHandler);
approvalsRoute.post("/grants/:id/revoke", revokeGrantHandler);
