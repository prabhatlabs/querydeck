import type { BgEffect, EncryptionStatus, LogRetention, ThemePalette } from "@querydeck/types";
import { DEFAULT_LOG_RETENTION, isLogRetention } from "@querydeck/types";
import { Page, PageBody, PageHeader } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { KeyRound, Layers, LogOut, Palette, ShieldCheck, Sun, Trash2 } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../lib/api";
import { useThemeSettings } from "../providers/theme-settings";
import { useAuthStore } from "../store/auth";
import { useDialogStore } from "../store/dialog";

const THEME_OPTIONS: { value: ThemePalette; label: string }[] = [
  { value: "amoled", label: "AMOLED" },
  { value: "amethyst-haze", label: "Amethyst Haze" },
  { value: "bubble-gum", label: "Bubble Gum" },
  { value: "caffeine", label: "Caffeine" },
  { value: "claude", label: "Claude" },
  { value: "claymorphism", label: "Claymorphism" },
  { value: "clean-slate", label: "Clean Slate" },
  { value: "cosmic-night", label: "Cosmic Night" },
  { value: "darkmatter", label: "Darkmatter" },
  { value: "graphite", label: "Graphite" },
  { value: "vercel", label: "Vercel" },
];

const EFFECT_OPTIONS: { value: BgEffect; label: string }[] = [
  { value: "none", label: "None" },
  { value: "bayer-dither", label: "Bayer Dither" },
];

const RETENTION_OPTIONS: { value: LogRetention; label: string }[] = [
  { value: "7", label: "7 days" },
  { value: "14", label: "14 days" },
  { value: "30", label: "30 days" },
  { value: "never", label: "Never" },
];

function sourceText(s: EncryptionStatus): string {
  if (s.source === "env")
    return "Key comes from the QUERYDECK_PASSPHRASE environment variable. Unset it to manage the key here.";
  if (s.source === "local-key") {
    const created = s.createdAt ? ` Created ${new Date(s.createdAt).toLocaleString()}.` : "";
    return `App-managed key file at ${s.keyPath} — created automatically, no setup needed.${created}`;
  }
  return "Key file unavailable — falling back to the built-in dev key. Changing the key here writes a proper key file.";
}

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const { prefs, setPalette, setEffect } = useThemeSettings();
  const open = useDialogStore((s) => s.open);
  const logout = useAuthStore((s) => s.logout);
  const nav = useNavigate();
  const [enc, setEnc] = useState<EncryptionStatus | null>(null);
  const [retention, setRetention] = useState<LogRetention | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .encryptionStatus()
      .then((s) => {
        if (!cancelled) setEnc(s);
      })
      .catch(() => {
        /* status row stays quiet */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .logRetention()
      .then((res) => {
        if (!cancelled) setRetention(res.retention);
      })
      .catch(() => {
        /* select stays disabled */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const changeRetention = async (next: LogRetention) => {
    const previous = retention;
    setRetention(next);
    try {
      const saved = await api.updateLogRetention(next);
      setRetention(saved.retention);
      toast.success("Log retention updated");
    } catch (err) {
      setRetention(previous);
      toast.error(err instanceof Error ? err.message : "Could not save log retention");
    }
  };

  return (
    <Page>
      <PageBody>
        <PageHeader title="Settings" description="Appearance, security, and session." />
        <div className="mt-6 divide-y border bg-background">
          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-medium">
                <Sun className="size-4" /> Color mode
              </div>
              <p className="text-xs text-muted-foreground">Choose light, dark, or match your system.</p>
            </div>
            <div className="w-fit shrink-0">
              <Select value={theme ?? "dark"} onValueChange={(v) => setTheme(v)}>
                <SelectTrigger className="w-48 capitalize">
                  <SelectValue />
                </SelectTrigger>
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
              <div className="flex items-center gap-2 font-medium">
                <Palette className="size-4" /> Theme
              </div>
              <p className="text-xs text-muted-foreground">Choose a color palette for light and dark mode.</p>
            </div>
            <div className="w-fit shrink-0">
              <Select value={prefs.palette} onValueChange={(v) => setPalette(v as ThemePalette)}>
                <SelectTrigger className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {THEME_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-medium">
                <Layers className="size-4" /> Background effect
              </div>
              <p className="text-xs text-muted-foreground">Add a subtle texture to page backgrounds.</p>
            </div>
            <div className="w-fit shrink-0">
              <Select value={prefs.effect} onValueChange={(v) => setEffect(v as BgEffect)}>
                <SelectTrigger className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EFFECT_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-medium">
                <Trash2 className="size-4" /> Log retention
              </div>
              <p className="text-xs text-muted-foreground">
                Automatically delete audit log entries older than this. Runs at startup and every 30 minutes.
              </p>
              {retention === "never" && (
                <p className="mt-1 text-xs text-destructive">
                  Even with "Never", only the newest 20,000 entries are kept — older entries are still removed once the
                  log passes that count.
                </p>
              )}
            </div>
            <div className="w-fit shrink-0">
              <Select
                value={retention ?? DEFAULT_LOG_RETENTION}
                onValueChange={(v) => {
                  if (isLogRetention(v)) void changeRetention(v);
                }}
                disabled={retention === null}
              >
                <SelectTrigger className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RETENTION_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-medium">
                <ShieldCheck className="size-4" /> Encryption
              </div>
              <p className="text-xs text-muted-foreground break-words">
                {enc ? sourceText(enc) : "Saved connection URIs are encrypted at rest."}
              </p>
            </div>
            <div className="w-fit shrink-0">
              <Button className="w-48" onClick={() => open("rotateEncryption")} disabled={enc?.source === "env"}>
                Change encryption key
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-medium">
                <KeyRound className="size-4" /> Password
              </div>
              <p className="text-xs text-muted-foreground">Change your password.</p>
            </div>
            <div className="w-fit shrink-0">
              <Button className="w-48" onClick={() => open("changePassword", {})}>
                Change password
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-medium">
                <LogOut className="size-4" /> Session
              </div>
              <p className="text-xs text-muted-foreground">Sign out of QueryDeck.</p>
            </div>
            <div className="w-fit shrink-0">
              <Button
                className="w-48"
                variant="destructive"
                onClick={() => {
                  logout();
                  nav("/login", { replace: true });
                }}
              >
                Log out
              </Button>
            </div>
          </div>
        </div>
      </PageBody>
    </Page>
  );
}
