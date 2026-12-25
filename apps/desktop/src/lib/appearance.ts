import {
  PREFERENCES_STORAGE_KEY,
  normalizePreferences,
  type AppPreferences,
  type DensityPreference,
  type FontSizePreference,
} from "@/lib/preferences-schema";

const FONT_SCALE: Record<FontSizePreference, number> = {
  small: 0.94,
  medium: 1,
  large: 1.08,
};

const DENSITY_SCALE: Record<DensityPreference, number> = {
  compact: 0.96,
  comfortable: 1,
};

export function appearanceZoom(preferences: Pick<AppPreferences, "density" | "fontSize">): number {
  return FONT_SCALE[preferences.fontSize] * DENSITY_SCALE[preferences.density];
}

/** Applies supported appearance preferences to the document root. */
export function applyAppearance(preferences: AppPreferences): void {
  if (typeof document === "undefined") {
    return;
  }
  const root = document.documentElement;
  root.dataset.density = preferences.density;
  root.dataset.fontSize = preferences.fontSize;
  root.dataset.accent = preferences.accent;
  const zoom = Number(appearanceZoom(preferences).toFixed(3));
  root.style.setProperty("--ui-zoom", zoom.toFixed(3));
  root.style.setProperty("--ui-zoom-inverse", (1 / zoom).toFixed(4));
}

/** Applies the cached appearance synchronously before React mounts. */
export function applyAppearanceFromCache(): void {
  if (typeof window === "undefined") {
    applyAppearance(normalizePreferences(undefined));
    return;
  }
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    applyAppearance(normalizePreferences(raw ? (JSON.parse(raw) as unknown) : undefined));
  } catch {
    applyAppearance(normalizePreferences(undefined));
  }
}
