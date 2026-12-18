import { Hono } from "hono";
import {
  listDatabasesHandler,
  listCollectionsHandler,
  describeCollectionHandler,
  findDocsHandler,
  exportDocsHandler,
  countDocsHandler,
  aggregateDocsHandler,
  writeDocsHandler,
  createCollectionHandler,
  dropCollectionHandler,
  distinctHandler,
  roleScriptHandler,
  schemaGraphHandler,
} from "../controllers/mongo.controller.js";

export const mongoRoute = new Hono();

mongoRoute.get("/mongo/databases", listDatabasesHandler);
mongoRoute.get("/mongo/collections", listCollectionsHandler);
mongoRoute.get("/mongo/describe", describeCollectionHandler);
mongoRoute.get("/mongo/schema-graph", schemaGraphHandler);
mongoRoute.get("/mongo/export", exportDocsHandler);
mongoRoute.post("/mongo/find", findDocsHandler);
mongoRoute.post("/mongo/count", countDocsHandler);
mongoRoute.post("/mongo/aggregate", aggregateDocsHandler);
mongoRoute.post("/mongo/distinct", distinctHandler);
mongoRoute.post("/mongo/write", writeDocsHandler);
mongoRoute.post("/mongo/create-collection", createCollectionHandler);
mongoRoute.post("/mongo/drop-collection", dropCollectionHandler);
mongoRoute.get("/mongo/role-script", roleScriptHandler);
