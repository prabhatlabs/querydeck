import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import router from "./router";
import { useAuthStore } from "./store/auth";
import { ThemeSettingsProvider } from "./providers/theme-settings";
import "./index.css";

function AuthBootstrap() {
  const loadUser = useAuthStore((s) => s.loadUser);
  useEffect(() => {
    loadUser();
  }, [loadUser]);
  return null;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider
      attribute="class"
      defaultTheme="dark"
      storageKey="querydeck-ui-theme"
      enableSystem
      disableTransitionOnChange
    >
      <ThemeSettingsProvider>
        <AuthBootstrap />
        <RouterProvider router={router} />
      </ThemeSettingsProvider>
    </ThemeProvider>
  </StrictMode>,
);
