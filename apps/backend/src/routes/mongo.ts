import { Hono } from "hono";
import {
  listDatabasesHandler,
  listCollectionsHandler,
  describeCollectionHandler,
  findDocsHandler,
  exportDocsHandler,
  importDocsHandler,
  countDocsHandler,
  aggregateDocsHandler,
  writeDocsHandler,
  createCollectionHandler,
  dropCollectionHandler,
  distinctHandler,
  roleScriptHandler,
  schemaGraphHandler,
  cancelQueryHandler,
  createIndexHandler,
  dropIndexHandler,
  dropDatabaseHandler,
  renameCollectionHandler,
  explainDocsHandler,
  historyHandler,
} from "../controllers/mongo.controller.js";

export const mongoRoute = new Hono();

mongoRoute.get("/mongo/databases", listDatabasesHandler);
mongoRoute.get("/mongo/collections", listCollectionsHandler);
mongoRoute.get("/mongo/describe", describeCollectionHandler);
mongoRoute.get("/mongo/schema-graph", schemaGraphHandler);
mongoRoute.get("/mongo/export", exportDocsHandler);
mongoRoute.post("/mongo/import", importDocsHandler);
mongoRoute.get("/mongo/history", historyHandler);
mongoRoute.post("/mongo/find", findDocsHandler);
mongoRoute.post("/mongo/cancel", cancelQueryHandler);
mongoRoute.post("/mongo/count", countDocsHandler);
mongoRoute.post("/mongo/aggregate", aggregateDocsHandler);
mongoRoute.post("/mongo/distinct", distinctHandler);
mongoRoute.post("/mongo/write", writeDocsHandler);
mongoRoute.post("/mongo/create-collection", createCollectionHandler);
mongoRoute.post("/mongo/drop-collection", dropCollectionHandler);
mongoRoute.post("/mongo/create-index", createIndexHandler);
mongoRoute.post("/mongo/drop-index", dropIndexHandler);
mongoRoute.post("/mongo/drop-database", dropDatabaseHandler);
mongoRoute.post("/mongo/rename-collection", renameCollectionHandler);
mongoRoute.post("/mongo/explain", explainDocsHandler);
mongoRoute.get("/mongo/role-script", roleScriptHandler);
