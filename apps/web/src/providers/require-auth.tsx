import { Navigate, Outlet } from "react-router-dom";
import { useAuthStore } from "../store/auth";
import { LoaderCircle } from "lucide-react";

export default function RequireAuth() {
  const status = useAuthStore((s) => s.status);

  if (status === "loading" || status === "idle") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (status !== "authenticated") {
    return <Navigate to="/login" replace />;
  }
  // mustChange is handled by AppLayout (forced ChangePassword dialog), not by bouncing to /login.
  return <Outlet />;
}
