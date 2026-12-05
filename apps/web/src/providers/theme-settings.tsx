// App-wide appearance preferences: palette + background effect. The server is the
// source of truth; localStorage is a cache so the chosen theme paints immediately.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  BG_EFFECTS,
  DEFAULT_UI_PREFERENCES,
  THEME_PALETTES,
  type BgEffect,
  type ThemePalette,
  type UiPreferences,
} from "@querydeck/types";
import { toast } from "sonner";
import { api } from "../lib/api";
import { useAuthStore } from "../store/auth";

const PALETTE_KEY = "querydeck-ui-palette";
const EFFECT_KEY = "querydeck-ui-effect";

type ThemeSettingsValue = {
  prefs: UiPreferences;
  setPalette: (palette: ThemePalette) => void;
  setEffect: (effect: BgEffect) => void;
};

const ThemeSettingsContext = createContext<ThemeSettingsValue | null>(null);

function isPalette(value: string | null): value is ThemePalette {
  return value !== null && (THEME_PALETTES as readonly string[]).includes(value);
}

function isEffect(value: string | null): value is BgEffect {
  return value !== null && (BG_EFFECTS as readonly string[]).includes(value);
}

function readCached(): UiPreferences {
  try {
    const palette = localStorage.getItem(PALETTE_KEY);
    const effect = localStorage.getItem(EFFECT_KEY);
    return {
      palette: isPalette(palette) ? palette : DEFAULT_UI_PREFERENCES.palette,
      effect: isEffect(effect) ? effect : DEFAULT_UI_PREFERENCES.effect,
    };
  } catch {
    return DEFAULT_UI_PREFERENCES;
  }
}

function applyPrefs(prefs: UiPreferences) {
  const root = document.documentElement;
  root.dataset.palette = prefs.palette;
  root.dataset.effect = prefs.effect;
}

function cachePrefs(prefs: UiPreferences) {
  try {
    localStorage.setItem(PALETTE_KEY, prefs.palette);
    localStorage.setItem(EFFECT_KEY, prefs.effect);
  } catch {
    // Private mode / storage disabled: server persistence still works.
  }
}

export function ThemeSettingsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<UiPreferences>(readCached);
  const prefsRef = useRef(prefs);
  const userChanged = useRef(false);
  const status = useAuthStore((s) => s.status);

  useLayoutEffect(() => {
    prefsRef.current = prefs;
    applyPrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    api
      .uiPreferences()
      .then((saved) => {
        if (cancelled || userChanged.current) return;
        setPrefs(saved);
        cachePrefs(saved);
      })
      .catch(() => {
        // Keep the cached theme when preferences cannot be loaded.
      });
    return () => {
      cancelled = true;
    };
  }, [status]);

  const persist = useCallback(async (next: UiPreferences, previous: UiPreferences) => {
    prefsRef.current = next;
    setPrefs(next);
    cachePrefs(next);
    applyPrefs(next);
    try {
      const saved = await api.updateUiPreferences(next);
      prefsRef.current = saved;
      setPrefs(saved);
      cachePrefs(saved);
      applyPrefs(saved);
    } catch {
      prefsRef.current = previous;
      setPrefs(previous);
      cachePrefs(previous);
      applyPrefs(previous);
      toast.error("Could not save appearance settings");
    }
  }, []);

  const update = useCallback(
    (patch: Partial<UiPreferences>) => {
      const previous = prefsRef.current;
      const next = { ...previous, ...patch };
      if (next.palette === previous.palette && next.effect === previous.effect) return;
      userChanged.current = true;
      void persist(next, previous);
    },
    [persist],
  );

  const value = useMemo<ThemeSettingsValue>(
    () => ({
      prefs,
      setPalette: (palette) => update({ palette }),
      setEffect: (effect) => update({ effect }),
    }),
    [prefs, update],
  );

  return <ThemeSettingsContext.Provider value={value}>{children}</ThemeSettingsContext.Provider>;
}

export function useThemeSettings(): ThemeSettingsValue {
  const ctx = useContext(ThemeSettingsContext);
  if (!ctx) throw new Error("useThemeSettings must be used inside ThemeSettingsProvider");
  return ctx;
}
