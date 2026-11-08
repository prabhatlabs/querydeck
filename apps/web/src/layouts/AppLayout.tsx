import { useEffect } from "react";
import { Outlet } from "react-router-dom";
import { useWorkspacesStore } from "../store/workspaces";
import { useDialogStore } from "../store/dialog";
import { useAuthStore } from "../store/auth";
import { DialogProvider } from "../providers/dialog-provider";
import {
  SidebarProvider,
  SidebarInset,
  SidebarTrigger,
} from "@dbhub/ui/components/ui/sidebar";
import { AppSidebar } from "./components/AppSidebar";

export function AppLayout() {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <AppSidebar />
      <div className="flex-1 overflow-hidden">
        <Outlet />
      </div>
    </div>
  );
}

export function AppWithSidebarLayout() {
  const { fetch, status } = useWorkspacesStore();
  useEffect(() => {
    if (status === "idle") fetch();
  }, [fetch, status]);

  return (
    <DialogProvider>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset>
          <header className="flex h-12 items-center gap-2 border-b px-4">
            <SidebarTrigger />
          </header>
          <main className="max-w-360 w-full mx-auto p-4 md:px-5">
            <Outlet />
          </main>
        </SidebarInset>
      </SidebarProvider>
    </DialogProvider>
  );
}
