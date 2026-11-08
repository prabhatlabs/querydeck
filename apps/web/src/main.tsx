import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "react-router-dom";
import { ThemeProvider } from "./providers/theme-provider";
import { DialogHost } from "./dialogs/DialogHost";
import router from "./router";
import { useAuthStore } from "./store/auth";
import "./index.css";

const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });

function AuthBootstrap() {
  const loadUser = useAuthStore((s) => s.loadUser);
  useEffect(() => { loadUser(); }, [loadUser]);
  return null;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider defaultTheme="dark" storageKey="dbhub-ui-theme">
      <QueryClientProvider client={qc}>
        <AuthBootstrap />
        <RouterProvider router={router} />
        <DialogHost />
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
