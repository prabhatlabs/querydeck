import { useEffect, useState } from "react";
import type { EncryptionStatus } from "@dbhub/types";
import { useTheme } from "../providers/theme-provider";
import { useDialogStore } from "../store/dialog";
import { useAuthStore } from "../store/auth";
import { useNavigate } from "react-router-dom";
import { Button } from "@dbhub/ui/components/ui/button";
import { Label } from "@dbhub/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@dbhub/ui/components/ui/select";
import { KeyRound, LogOut, Palette, ShieldCheck } from "lucide-react";
import { Page, PageHeader } from "@dbhub/ui";
import { api } from "../lib/api";

function sourceText(s: EncryptionStatus): string {
  if (s.source === "env") return "Key comes from the DBHUB_PASSPHRASE environment variable. Unset it to manage the key here.";
  if (s.source === "local-key") {
    const created = s.createdAt ? ` Created ${new Date(s.createdAt).toLocaleString()}.` : "";
    return `App-managed key file at ${s.keyPath} — created automatically, no setup needed.${created}`;
  }
  return "Key file unavailable — falling back to the built-in dev key. Changing the key here writes a proper key file.";
}

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const open = useDialogStore((s) => s.open);
  const logout = useAuthStore((s) => s.logout);
  const nav = useNavigate();
  const [enc, setEnc] = useState<EncryptionStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.encryptionStatus().then((s) => { if (!cancelled) setEnc(s); }).catch(() => { /* status row stays quiet */ });
    return () => { cancelled = true; };
  }, []);

  return (
    <Page>
      <PageHeader title="Settings" description="Appearance, security, and session." />
      <div className="mt-6 divide-y border">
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
            <div className="flex items-center gap-2 font-medium"><ShieldCheck className="size-4" /> Encryption</div>
            <p className="text-sm text-muted-foreground break-words">
              {enc ? sourceText(enc) : "Saved connection URIs are encrypted at rest."}
            </p>
          </div>
          <div className="w-fit shrink-0">
            <Button onClick={() => open("rotateEncryption")} disabled={enc?.source === "env"}>Change encryption key</Button>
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
            <Button variant="destructive" onClick={() => { logout(); nav("/login", { replace: true }); }}>Log out</Button>
          </div>
        </div>
      </div>
    </Page>
  );
}
