import { Hono } from "hono";
import {
  deleteSchemaLayoutHandler,
  getSchemaLayoutHandler,
  saveSchemaLayoutHandler,
} from "../controllers/schema-layout.controller.js";

export const schemaLayoutRoute = new Hono();

schemaLayoutRoute.get("/schema-layout", getSchemaLayoutHandler);
schemaLayoutRoute.put("/schema-layout", saveSchemaLayoutHandler);
schemaLayoutRoute.delete("/schema-layout", deleteSchemaLayoutHandler);
