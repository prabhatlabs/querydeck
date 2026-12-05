import type { BgEffect, EncryptionStatus, ThemePalette } from "@querydeck/types";
import { Page, PageBody, PageHeader } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { KeyRound, Layers, LogOut, Palette, ShieldCheck, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useThemeSettings } from "../providers/theme-settings";
import { useAuthStore } from "../store/auth";
import { useDialogStore } from "../store/dialog";

const THEME_OPTIONS: { value: ThemePalette; label: string }[] = [
  { value: "amoled", label: "AMOLED" },
  { value: "moss", label: "Moss" },
  { value: "low-tide", label: "Low Tide" },
  { value: "fuji-morning", label: "Fuji Morning" },
  { value: "snow-country", label: "Snow Country" },
  { value: "persimmon-haze", label: "Persimmon Haze" },
  { value: "autumn-ridge", label: "Autumn Ridge" },
  { value: "red-horizon", label: "Red Horizon" },
];

const EFFECT_OPTIONS: { value: BgEffect; label: string }[] = [
  { value: "none", label: "None" },
  { value: "engraving", label: "Engraving" },
  { value: "wave-lines", label: "Wave Lines" },
  { value: "contour-bands", label: "Contour Bands" },
  { value: "ascii", label: "ASCII" },
  { value: "bayer-dither", label: "Bayer Dither" },
  { value: "diamond-dots", label: "Diamond Dots" },
  { value: "halftone", label: "Halftone" },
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
