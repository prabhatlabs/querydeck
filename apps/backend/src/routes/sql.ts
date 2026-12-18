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
  editColumnHandler,
  createTableHandler,
  dropTableHandler,
  schemaGraphHandler,
  resumeQueryHandler,
} from "../controllers/sql.controller.js";

export const sqlRoute = new Hono();

sqlRoute.get("/sql/schemas", listSchemasHandler);
sqlRoute.get("/sql/tables", listTablesHandler);
sqlRoute.get("/sql/describe", describeTableHandler);
sqlRoute.get("/sql/data", readDataHandler);
sqlRoute.post("/sql/query", runQueryHandler);
sqlRoute.post("/sql/resume", resumeQueryHandler);
sqlRoute.post("/sql/write", sqlWriteHandler);
sqlRoute.post("/sql/add-column", addColumnHandler);
sqlRoute.post("/sql/edit-column", editColumnHandler);
sqlRoute.post("/sql/create-table", createTableHandler);
sqlRoute.post("/sql/drop-table", dropTableHandler);
sqlRoute.get("/sql/schema-graph", schemaGraphHandler);
sqlRoute.get("/sql/export", exportDataHandler);
sqlRoute.get("/sql/role-script", roleScriptHandler);
