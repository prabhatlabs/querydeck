// Custom theme provider (Outflow pattern): toggles .dark/.light on <html>, persists to localStorage.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Theme = "dark" | "light" | "system";

type ThemeProviderState = { theme: Theme; setTheme: (t: Theme) => void };

const ThemeProviderContext = createContext<ThemeProviderState>({ theme: "system", setTheme: () => null });

export function useTheme() {
  const ctx = useContext(ThemeProviderContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}

export function ThemeProvider({ children, defaultTheme = "system", storageKey = "dbhub-ui-theme" }: { children: ReactNode; defaultTheme?: Theme; storageKey?: string }) {
  const [theme, setThemeState] = useState<Theme>(() => (localStorage.getItem(storageKey) as Theme) || defaultTheme);

  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove("light", "dark");
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const resolved = theme === "system" ? (mq.matches ? "dark" : "light") : theme;
      root.classList.add(resolved);
    };
    apply();
    mq.addEventListener("change", apply);
    localStorage.setItem(storageKey, theme);
    return () => mq.removeEventListener("change", apply);
  }, [theme, storageKey]);

  const value = { theme, setTheme: setThemeState };
  return <ThemeProviderContext.Provider value={value}>{children}</ThemeProviderContext.Provider>;
}
