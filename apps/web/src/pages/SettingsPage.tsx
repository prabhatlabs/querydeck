import { useTheme } from "../providers/theme-provider";
import { useDialogStore } from "../store/dialog";
import { useAuthStore } from "../store/auth";
import { useNavigate } from "react-router-dom";
import { Button } from "@dbhub/ui/components/ui/button";
import { Label } from "@dbhub/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@dbhub/ui/components/ui/select";
import { KeyRound, LogOut, Palette } from "lucide-react";
import { Page, PageHeader } from "@dbhub/ui";

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const open = useDialogStore((s) => s.open);
  const logout = useAuthStore((s) => s.logout);
  const nav = useNavigate();

  return (
    <Page>
      <PageHeader title="Settings" description="Appearance, security, and session." />
      <div className="mt-6 divide-y rounded-md border">
        <div className="flex items-center justify-between gap-4 p-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 font-medium"><Palette className="size-4" /> Theme</div>
            <p className="text-sm text-muted-foreground">Choose how DBHub looks.</p>
          </div>
          <div className="w-fit shrink-0">
            <Select value={theme} onValueChange={(v) => setTheme(v as typeof theme)}>
              <SelectTrigger className="w-40 capitalize"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="light">Light</SelectItem>
                <SelectItem value="dark">Dark</SelectItem>
                <SelectItem value="system">System</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 p-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 font-medium"><KeyRound className="size-4" /> Password</div>
            <p className="text-sm text-muted-foreground">Change your password.</p>
          </div>
          <div className="w-fit shrink-0">
            <Button onClick={() => open("changePassword", {})}>Change password</Button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 p-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 font-medium"><LogOut className="size-4" /> Session</div>
            <p className="text-sm text-muted-foreground">Sign out of DBHub.</p>
          </div>
          <div className="w-fit shrink-0">
            <Button variant="outline" onClick={() => { logout(); nav("/login", { replace: true }); }}>Log out</Button>
          </div>
        </div>
      </div>
    </Page>
  );
}
