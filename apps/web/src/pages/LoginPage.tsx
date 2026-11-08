import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { authApi } from "../lib/auth";
import { useNavigate } from "react-router-dom";
import { useAuthStore } from "../store/auth";
import { Button } from "@dbhub/ui/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@dbhub/ui/components/ui/card";
import { Input } from "@dbhub/ui/components/ui/input";
import { Label } from "@dbhub/ui/components/ui/label";

export default function LoginPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const { data: status } = useQuery({ queryKey: ["auth-status"], queryFn: authApi.status });
  const showDefault = !!status?.mustChange;

  const refresh = useAuthStore((s) => s.refresh);
  const login = useMutation({
    mutationFn: authApi.login,
    onSuccess: async () => {
      qc.invalidateQueries({ queryKey: ["auth-me"] });
      qc.invalidateQueries({ queryKey: ["auth-status"] });
      await refresh();
      nav("/", { replace: true });
    },
  });

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">DBHub</CardTitle>
          <CardDescription>Your databases. Your agents. Your rules.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); login.mutate(password); }}>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={showDefault ? status?.initialPassword ?? "admin@123" : "Enter your password"}
                autoFocus
              />
              {showDefault && (
                <p className="text-xs text-muted-foreground">
                  Default password is <code>{status?.initialPassword ?? "admin@123"}</code> — change it after logging in. (Initial-setup hint; hidden once changed.)
                </p>
              )}
            </div>
            {login.error && <p className="text-sm text-destructive">{String((login.error as Error).message)}</p>}
            <Button type="submit" disabled={login.isPending || !password} className="w-full">
              {login.isPending ? "Signing in..." : "Log in"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
