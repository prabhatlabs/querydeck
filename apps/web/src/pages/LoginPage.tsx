import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { useAuthStore } from "../store/auth";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@querydeck/ui/components/ui/card";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";

export default function LoginPage() {
  const nav = useNavigate();
  const { authStatus, fetchStatus, login } = useAuthStore(
    useShallow((s) => ({ authStatus: s.authStatus, fetchStatus: s.fetchStatus, login: s.login })),
  );
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  // Initial-setup hint: only shown while the server reports an initial password.
  const initialPassword = authStatus?.initialPassword ?? null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await login(password);
      nav("/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="theme-surface flex min-h-dvh items-center justify-center p-4 text-foreground">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">QueryDeck</CardTitle>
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
                placeholder="Enter your password"
                autoFocus
              />
              {initialPassword && (
                <p className="text-xs text-muted-foreground">
                  Default password is <code>{initialPassword}</code> — change it after logging in. (Initial-setup hint;
                  hidden once changed.)
                </p>
              )}
            </div>
            {error && <StateMessage variant="error" boxed={false} title={error} />}
            <Button type="submit" disabled={pending || !password} className="w-full">
              {pending ? "Signing in..." : "Log in"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
