import { Hono } from "hono";
import {
  listSchemasHandler,
  listTablesHandler,
  describeTableHandler,
  readDataHandler,
  runQueryHandler,
  exportDataHandler,
  roleScriptHandler,
  sqlWriteHandler,
  addColumnHandler,
  renameColumnHandler,
  schemaGraphHandler,
} from "../controllers/sql.controller.js";

export const sqlRoute = new Hono();

sqlRoute.get("/sql/schemas", listSchemasHandler);
sqlRoute.get("/sql/tables", listTablesHandler);
sqlRoute.get("/sql/describe", describeTableHandler);
sqlRoute.get("/sql/data", readDataHandler);
sqlRoute.post("/sql/query", runQueryHandler);
sqlRoute.post("/sql/write", sqlWriteHandler);
sqlRoute.post("/sql/add-column", addColumnHandler);
sqlRoute.post("/sql/rename-column", renameColumnHandler);
sqlRoute.get("/sql/schema-graph", schemaGraphHandler);
sqlRoute.get("/sql/export", exportDataHandler);
sqlRoute.get("/sql/role-script", roleScriptHandler);
