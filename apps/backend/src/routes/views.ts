import { Hono } from "hono";
import {
  createViewHandler,
  deleteViewHandler,
  listViewsHandler,
  runViewHandler,
  updateViewHandler,
} from "../controllers/views.controller.js";

export const viewsRoute = new Hono();

viewsRoute.get("/views", listViewsHandler);
viewsRoute.post("/views", createViewHandler);
viewsRoute.put("/views/:id", updateViewHandler);
viewsRoute.delete("/views/:id", deleteViewHandler);
viewsRoute.post("/views/:id/run", runViewHandler);
