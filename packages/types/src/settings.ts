// UI preferences (Settings page). Palette + background effect are app-wide and
// stored server-side; light/dark/system stays in next-themes (browser-local).
export const THEME_PALETTES = [
  "amoled",
  "amethyst-haze",
  "bubble-gum",
  "caffeine",
  "claude",
  "claymorphism",
  "clean-slate",
  "cosmic-night",
  "darkmatter",
  "graphite",
  "vercel",
] as const;
export type ThemePalette = (typeof THEME_PALETTES)[number];

export const BG_EFFECTS = ["none", "bayer-dither"] as const;
export type BgEffect = (typeof BG_EFFECTS)[number];

export function isThemePalette(value: unknown): value is ThemePalette {
  return typeof value === "string" && (THEME_PALETTES as readonly string[]).includes(value);
}

export function isBgEffect(value: unknown): value is BgEffect {
  return typeof value === "string" && (BG_EFFECTS as readonly string[]).includes(value);
}

export interface UiPreferences {
  palette: ThemePalette;
  effect: BgEffect;
}

export const DEFAULT_UI_PREFERENCES: UiPreferences = { palette: "amoled", effect: "none" };

// Log retention (Settings page + Query Log delete dialog). "never" disables the
// age-based prune, but a 20,000-row cap still applies so the log stays bounded.
export const LOG_RETENTIONS = ["7", "14", "30", "never"] as const;
export type LogRetention = (typeof LOG_RETENTIONS)[number];
export const DEFAULT_LOG_RETENTION: LogRetention = "14";

export function isLogRetention(value: unknown): value is LogRetention {
  return typeof value === "string" && (LOG_RETENTIONS as readonly string[]).includes(value);
}

export interface LogRetentionResponse {
  retention: LogRetention;
}

// Encryption settings (Settings page). Describes where the workspace-encryption key lives.
// Never contains the key itself.
export type EncryptionSource = "env" | "local-key" | "dev-fallback";

export interface EncryptionStatus {
  /** "env" = QUERYDECK_PASSPHRASE override, "local-key" = app-managed ~/.querydeck/key.json, "dev-fallback" = legacy dev passphrase. */
  source: EncryptionSource;
  createdAt: string | null;
  updatedAt: string | null;
  /** Path of the key file (not secret, shown for transparency). */
  keyPath: string;
}

export interface RotateEncryptionResponse {
  ok: boolean;
  /** Number of saved connection URIs re-encrypted under the new key. */
  reencrypted: number;
}
