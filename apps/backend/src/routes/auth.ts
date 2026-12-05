// Single-user auth endpoints (public: status + login; auth'd: me, change-password, logout).
import { Hono } from "hono";
import {
  authStatusHandler,
  loginHandler,
  meHandler,
  changePasswordHandler,
  logoutHandler,
} from "../controllers/auth.controller.js";

export const authRoute = new Hono();

authRoute.get("/auth/status", authStatusHandler);
authRoute.post("/auth/login", loginHandler);
authRoute.get("/auth/me", meHandler);
authRoute.post("/auth/change-password", changePasswordHandler);
authRoute.post("/auth/logout", logoutHandler);
