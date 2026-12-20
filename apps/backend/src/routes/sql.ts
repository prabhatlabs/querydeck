import { Hono } from "hono";
import {
  listSchemasHandler,
  listTablesHandler,
  describeTableHandler,
  readDataHandler,
  runQueryHandler,
  exportDataHandler,
  importDataHandler,
  roleScriptHandler,
  sqlWriteHandler,
  addColumnHandler,
  editColumnHandler,
  createTableHandler,
  dropTableHandler,
  schemaGraphHandler,
  resumeQueryHandler,
  classifyHandler,
  cancelQueryHandler,
  completionHandler,
  dropColumnHandler,
  createIndexHandler,
  dropIndexHandler,
  truncateTableHandler,
  renameTableHandler,
  createSchemaHandler,
  dropSchemaHandler,
  createViewHandler,
  addForeignKeyHandler,
  dropConstraintHandler,
  addConstraintHandler,
  transactionHandler,
  ddlHandler,
  listObjectsHandler,
  objectDefinitionHandler,
} from "../controllers/sql.controller.js";

export const sqlRoute = new Hono();

sqlRoute.get("/sql/schemas", listSchemasHandler);
sqlRoute.get("/sql/tables", listTablesHandler);
sqlRoute.get("/sql/describe", describeTableHandler);
sqlRoute.get("/sql/ddl", ddlHandler);
sqlRoute.get("/sql/data", readDataHandler);
sqlRoute.post("/sql/query", runQueryHandler);
sqlRoute.post("/sql/classify", classifyHandler);
sqlRoute.post("/sql/cancel", cancelQueryHandler);
sqlRoute.post("/sql/resume", resumeQueryHandler);
sqlRoute.post("/sql/write", sqlWriteHandler);
sqlRoute.post("/sql/add-column", addColumnHandler);
sqlRoute.post("/sql/edit-column", editColumnHandler);
sqlRoute.post("/sql/create-table", createTableHandler);
sqlRoute.post("/sql/drop-table", dropTableHandler);
sqlRoute.get("/sql/schema-graph", schemaGraphHandler);
sqlRoute.get("/sql/objects", listObjectsHandler);
sqlRoute.get("/sql/completion", completionHandler);
sqlRoute.post("/sql/drop-column", dropColumnHandler);
sqlRoute.post("/sql/create-index", createIndexHandler);
sqlRoute.post("/sql/drop-index", dropIndexHandler);
sqlRoute.post("/sql/truncate", truncateTableHandler);
sqlRoute.post("/sql/rename-table", renameTableHandler);
sqlRoute.post("/sql/create-schema", createSchemaHandler);
sqlRoute.post("/sql/drop-schema", dropSchemaHandler);
sqlRoute.post("/sql/create-view", createViewHandler);
sqlRoute.post("/sql/add-foreign-key", addForeignKeyHandler);
sqlRoute.post("/sql/drop-constraint", dropConstraintHandler);
sqlRoute.post("/sql/add-constraint", addConstraintHandler);
sqlRoute.post("/sql/transaction", transactionHandler);
sqlRoute.get("/sql/export", exportDataHandler);
sqlRoute.post("/sql/import", importDataHandler);
sqlRoute.get("/sql/role-script", roleScriptHandler);
