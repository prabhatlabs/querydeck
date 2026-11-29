import { Hono } from "hono";
import { listSchemasHandler, listTablesHandler, describeTableHandler, readDataHandler, runQueryHandler, exportDataHandler, roleScriptHandler, sqlWriteHandler } from "../controllers/sql.controller.js";

export const sqlRoute = new Hono();

sqlRoute.get("/sql/schemas", listSchemasHandler);
sqlRoute.get("/sql/tables", listTablesHandler);
sqlRoute.get("/sql/describe", describeTableHandler);
sqlRoute.get("/sql/data", readDataHandler);
sqlRoute.post("/sql/query", runQueryHandler);
sqlRoute.post("/sql/write", sqlWriteHandler);
sqlRoute.get("/sql/export", exportDataHandler);
sqlRoute.get("/sql/role-script", roleScriptHandler);
