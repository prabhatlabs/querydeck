import { useEffect, useRef } from "react";
import { Outlet } from "react-router-dom";
import { useTheme } from "next-themes";
import { Toaster } from "sonner";
import { useShallow } from "zustand/react/shallow";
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

export function AppWithSidebarLayout() {
  const { fetch, status } = useWorkspacesStore(useShallow((s) => ({ fetch: s.fetch, status: s.status })));
  const mustChange = useAuthStore((s) => s.mustChange);
  const open = useDialogStore((s) => s.open);
  const forcedDialogId = useRef<string | null>(null);
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (status === "idle") fetch();
  }, [fetch, status]);

  // Forced password change: open once; the dialog closes itself on success
  // (mustChange flips false) and cannot be dismissed while forced.
  useEffect(() => {
    if (mustChange && !forcedDialogId.current) {
      forcedDialogId.current = open("changePassword", { force: true });
    } else if (!mustChange) {
      forcedDialogId.current = null;
    }
  }, [mustChange, open]);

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
      <Toaster theme={resolvedTheme === "light" ? "light" : "dark"} position="bottom-right" richColors closeButton />
    </DialogProvider>
  );
}