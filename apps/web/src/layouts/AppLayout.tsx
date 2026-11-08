import { useEffect } from "react";
import { Outlet } from "react-router-dom";
import { useWorkspacesStore } from "../store/workspaces";
import { useDialogStore } from "../store/dialog";
import { useAuthStore } from "../store/auth";
import { DialogProvider } from "../providers/dialog-provider";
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
      <div className="data-[sidebar=true]:md:pl-0 md:p-3 bg-sidebar w-full">
        <div className="md:rounded-4xl bg-background md:border md:p-2">
          <div className="relative min-h-dvh md:min-h-[calc(100dvh-42px)] max-h-dvh md:max-h-[calc(100dvh-42px)] h-full overflow-auto">
            <AppSidebar onChangePassword={() => open("changePassword", {})} onLogout={() => logout()} />
            <main className="max-w-360 w-full mx-auto p-4 md:px-5">
              <Outlet />
            </main>
          </div>
        </div>
      </div>
    </DialogProvider>
  );
}
