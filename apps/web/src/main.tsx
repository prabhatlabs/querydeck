import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { ThemeProvider } from "./providers/theme-provider";
import router from "./router";
import { useAuthStore } from "./store/auth";
import "./index.css";

function AuthBootstrap() {
  const loadUser = useAuthStore((s) => s.loadUser);
  useEffect(() => { loadUser(); }, [loadUser]);
  return null;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider defaultTheme="dark" storageKey="dbhub-ui-theme">
      <AuthBootstrap />
      <RouterProvider router={router} />
    </ThemeProvider>
  </StrictMode>,
);
