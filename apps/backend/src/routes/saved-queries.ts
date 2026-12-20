import { Hono } from "hono";
import {
  createSavedQueryHandler,
  deleteSavedQueryHandler,
  listSavedQueriesHandler,
  updateSavedQueryHandler,
} from "../controllers/saved-queries.controller.js";

export const savedQueriesRoute = new Hono();

savedQueriesRoute.get("/saved-queries", listSavedQueriesHandler);
savedQueriesRoute.post("/saved-queries", createSavedQueryHandler);
savedQueriesRoute.put("/saved-queries/:id", updateSavedQueryHandler);
savedQueriesRoute.delete("/saved-queries/:id", deleteSavedQueryHandler);
