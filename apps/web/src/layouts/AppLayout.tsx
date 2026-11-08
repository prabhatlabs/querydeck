import { useEffect } from "react";
import { Outlet } from "react-router-dom";
import { AppSidebar } from "./components/AppSidebar";
import { useDialogStore } from "../store/dialog";
import { useAuthStore } from "../store/auth";

export function AppLayout() {
  const open = useDialogStore((s) => s.open);
  const logout = useAuthStore((s) => s.logout);
  const mustChange = useAuthStore((s) => s.mustChange);

  useEffect(() => {
    if (mustChange) open("changePassword", { force: true });
  }, [mustChange, open]);
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <AppSidebar
        onChangePassword={() => open("changePassword", {})}
        onLogout={() => logout()}
      />
      <div className="flex-1 overflow-hidden">
        <Outlet />
      </div>
    </div>
  );
}
