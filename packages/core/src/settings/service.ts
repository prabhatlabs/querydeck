// App-wide UI preferences (palette + background effect). Single-user app, so a
// key/value row is enough; JSON keeps the shape extensible.
import { DEFAULT_UI_PREFERENCES, isBgEffect, isThemePalette, type UiPreferences } from "@querydeck/types";
import type { Db } from "../db/client.js";

const UI_KEY = "ui";

export function getUiPreferences(db: Db): UiPreferences {
  const row = db.prepare(`SELECT value FROM app_settings WHERE key = ?`).get(UI_KEY) as { value: string } | undefined;
  if (!row) return DEFAULT_UI_PREFERENCES;
  try {
    const parsed = JSON.parse(row.value) as Partial<UiPreferences>;
    return {
      palette: isThemePalette(parsed.palette) ? parsed.palette : DEFAULT_UI_PREFERENCES.palette,
      effect: isBgEffect(parsed.effect) ? parsed.effect : DEFAULT_UI_PREFERENCES.effect,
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
