// App-wide UI preferences (palette + background effect). Single-user app, so a
// key/value row is enough; JSON keeps the shape extensible.
import {
  BG_EFFECTS,
  DEFAULT_UI_PREFERENCES,
  THEME_PALETTES,
  type BgEffect,
  type ThemePalette,
  type UiPreferences,
} from "@querydeck/types";
import type { Db } from "../db/client.js";

const UI_KEY = "ui";

function isPalette(value: unknown): value is ThemePalette {
  return typeof value === "string" && (THEME_PALETTES as readonly string[]).includes(value);
}

function isEffect(value: unknown): value is BgEffect {
  return typeof value === "string" && (BG_EFFECTS as readonly string[]).includes(value);
}

export function getUiPreferences(db: Db): UiPreferences {
  const row = db.prepare(`SELECT value FROM app_settings WHERE key = ?`).get(UI_KEY) as
    | { value: string }
    | undefined;
  if (!row) return DEFAULT_UI_PREFERENCES;
  try {
    const parsed = JSON.parse(row.value) as Partial<UiPreferences>;
    return {
      palette: isPalette(parsed.palette) ? parsed.palette : DEFAULT_UI_PREFERENCES.palette,
      effect: isEffect(parsed.effect) ? parsed.effect : DEFAULT_UI_PREFERENCES.effect,
    };
  } catch {
    return DEFAULT_UI_PREFERENCES;
  }
}

export function setUiPreferences(db: Db, prefs: UiPreferences): UiPreferences {
  db.prepare(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
  ).run(UI_KEY, JSON.stringify(prefs));
  return prefs;
}
