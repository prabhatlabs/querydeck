// Settings endpoints (auth-gated via requireAuth): encryption status + key rotation,
// app-wide UI preferences (palette + background effect), and log retention.
import { Hono } from "hono";
import {
  encryptionStatusHandler,
  logRetentionHandler,
  rotateEncryptionHandler,
  uiPreferencesHandler,
  updateLogRetentionHandler,
  updateUiPreferencesHandler,
} from "../controllers/settings.controller.js";

export const settingsRoute = new Hono();

settingsRoute.get("/settings/encryption", encryptionStatusHandler);
settingsRoute.post("/settings/encryption/rotate", rotateEncryptionHandler);
settingsRoute.get("/settings/ui", uiPreferencesHandler);
settingsRoute.put("/settings/ui", updateUiPreferencesHandler);
settingsRoute.get("/settings/log-retention", logRetentionHandler);
settingsRoute.put("/settings/log-retention", updateLogRetentionHandler);
