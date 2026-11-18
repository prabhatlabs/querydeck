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
import ConnectionStatus from "../components/common/ConnectionStatus";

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
        <SidebarInset className="h-dvh overflow-hidden [--top-navbar-height:--spacing(12)]">
          <header className="sticky top-0 z-20 flex h-(--top-navbar-height) shrink-0 items-center gap-2 border-b bg-background px-4">
            <SidebarTrigger />
            <ConnectionStatus />
          </header>
          <main className=" w-full flex-1 min-h-0 overflow-clip mx-auto">
            <Outlet />
          </main>
        </SidebarInset>
      </SidebarProvider>
    </DialogProvider>
  );
}
