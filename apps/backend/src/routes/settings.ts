// Settings endpoints (auth-gated via requireAuth): encryption status + key rotation,
// plus app-wide UI preferences (palette + background effect).
import { Hono } from "hono";
import {
  encryptionStatusHandler,
  rotateEncryptionHandler,
  uiPreferencesHandler,
  updateUiPreferencesHandler,
} from "../controllers/settings.controller.js";

export const settingsRoute = new Hono();

settingsRoute.get("/settings/encryption", encryptionStatusHandler);
settingsRoute.post("/settings/encryption/rotate", rotateEncryptionHandler);
settingsRoute.get("/settings/ui", uiPreferencesHandler);
settingsRoute.put("/settings/ui", updateUiPreferencesHandler);
