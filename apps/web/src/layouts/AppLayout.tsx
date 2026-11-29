import { useEffect, useRef } from "react";
import { Outlet } from "react-router-dom";
import { useTheme } from "next-themes";
import { Toaster } from "sonner";
import { useAuthStore } from "../store/auth";
import { useDialogStore } from "../store/dialog";
import { DialogProvider } from "../providers/dialog-provider";
// import {
//   SidebarProvider,
//   SidebarInset,
//   SidebarTrigger,
// } from "@querydeck/ui/components/ui/sidebar";
// import { AppSidebar } from "./components/AppSidebar";
import { TopNavbar } from "./components/TopNavbar";

export function AppWithSidebarLayout() {
  const mustChange = useAuthStore((s) => s.mustChange);
  const open = useDialogStore((s) => s.open);
  const forcedDialogId = useRef<string | null>(null);
  const { resolvedTheme } = useTheme();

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
      {/* <SidebarProvider> */}
      {/* <AppSidebar /> */}
      {/* <SidebarInset className="h-dvh overflow-hidden [--top-navbar-height:--spacing(12)]"> */}
      <div className="flex h-dvh flex-col overflow-hidden">
        <TopNavbar />
        <main className="w-full flex-1 min-h-0 overflow-clip mx-auto">
          <Outlet />
        </main>
      </div>
      {/* </SidebarInset> */}
      {/* </SidebarProvider> */}
      <Toaster theme={resolvedTheme === "light" ? "light" : "dark"} position="bottom-right" richColors closeButton />
    </DialogProvider>
  );
}
