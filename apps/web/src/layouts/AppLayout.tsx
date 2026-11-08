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
  const open = useDialogStore((s) => s.open);
  const logout = useAuthStore((s) => s.logout);
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <AppSidebar onChangePassword={() => open("changePassword", {})} onLogout={() => logout()} />
      <div className="flex-1 overflow-hidden">
        <Outlet />
      </div>
    </div>
  );
}

export function AppWithSidebarLayout() {
  const { fetch, status } = useWorkspacesStore();
  const open = useDialogStore((s) => s.open);
  const logout = useAuthStore((s) => s.logout);
  useEffect(() => {
    if (status === "idle") fetch();
  }, [fetch, status]);

  return (
    <DialogProvider>
      <SidebarProvider>
        <AppSidebar onChangePassword={() => open("changePassword", {})} onLogout={() => logout()} />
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
