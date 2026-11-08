import { useState, useEffect } from "react";
import { authApi } from "../lib/auth";
import { useNavigate } from "react-router-dom";
import { useAuthStore } from "../store/auth";
import { Button } from "@dbhub/ui/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@dbhub/ui/components/ui/card";
import { Input } from "@dbhub/ui/components/ui/input";
import { Label } from "@dbhub/ui/components/ui/label";

export default function LoginPage() {
  const nav = useNavigate();
  const auth = useAuthStore();
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { auth.fetchStatus(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const status = auth.authStatus;
  const showDefault = !!status?.mustChange;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true); setError(null);
    try {
      await auth.login(password);
      nav("/", { replace: true });
    } catch (err) {
      setError(String((err as Error).message));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">DBHub</CardTitle>
          <CardDescription>Your databases. Your agents. Your rules.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-3" onSubmit={submit}>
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
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={pending || !password} className="w-full">
              {pending ? "Signing in..." : "Log in"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
