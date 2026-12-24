import {
  THEME_CACHE_KEY,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/preferences-schema";

const SYSTEM_THEME_QUERY = "(prefers-color-scheme: dark)";
const THEME_COLORS: Record<ResolvedTheme, string> = {
  dark: "#0C1219",
  light: "#F3F6F8",
};

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === "system") {
    return systemPrefersDark ? "dark" : "light";
  }
  return preference;
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia(SYSTEM_THEME_QUERY).matches;
}

export function subscribeToSystemTheme(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const mediaQuery = window.matchMedia(SYSTEM_THEME_QUERY);
  if (typeof mediaQuery.addEventListener === "function") {
    mediaQuery.addEventListener("change", onChange);
    return () => mediaQuery.removeEventListener("change", onChange);
  }
  mediaQuery.addListener(onChange);
  return () => mediaQuery.removeListener(onChange);
}

export function applyResolvedTheme(theme: ResolvedTheme): void {
  if (typeof document === "undefined") {
    return;
  }
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    meta.content = THEME_COLORS[theme];
  }
}

export function readCachedTheme(): ThemePreference | null {
  try {
    const cached = window.localStorage.getItem(THEME_CACHE_KEY);
    return cached === "dark" || cached === "light" || cached === "system" ? cached : null;
  } catch {
    return null;
  }
}

export function writeCachedTheme(theme: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_CACHE_KEY, theme);
  } catch {
    // A blocked cache must never prevent preference changes.
  }
}

/** Applies the cached theme synchronously before React renders to avoid a flash. */
export function applyThemeFromCache(): void {
  const cached = readCachedTheme() ?? "dark";
  applyResolvedTheme(resolveTheme(cached, getSystemPrefersDark()));
}
