// Settings endpoints (auth-gated via requireAuth): encryption status + key rotation.
import { Hono } from "hono";
import { encryptionStatusHandler, rotateEncryptionHandler } from "../controllers/settings.controller.js";

export const settingsRoute = new Hono();

settingsRoute.get("/settings/encryption", encryptionStatusHandler);
settingsRoute.post("/settings/encryption/rotate", rotateEncryptionHandler);
