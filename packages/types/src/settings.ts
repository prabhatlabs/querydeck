// UI preferences (Settings page). Palette + background effect are app-wide and
// stored server-side; light/dark/system stays in next-themes (browser-local).
export const THEME_PALETTES = [
  "amoled",
  "moss",
  "low-tide",
  "fuji-morning",
  "snow-country",
  "persimmon-haze",
  "autumn-ridge",
  "red-horizon",
] as const;
export type ThemePalette = (typeof THEME_PALETTES)[number];

export const BG_EFFECTS = [
  "none",
  "engraving",
  "wave-lines",
  "contour-bands",
  "ascii",
  "bayer-dither",
  "diamond-dots",
  "halftone",
] as const;
export type BgEffect = (typeof BG_EFFECTS)[number];

export interface UiPreferences {
  palette: ThemePalette;
  effect: BgEffect;
}

export const DEFAULT_UI_PREFERENCES: UiPreferences = { palette: "amoled", effect: "none" };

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
