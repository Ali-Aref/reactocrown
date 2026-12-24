import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@/lib/platform";
import {
  PREFERENCES_STORAGE_KEY,
  normalizePreferences,
  type AppPreferences,
} from "@/lib/preferences-schema";
import { writeCachedTheme } from "@/lib/theme";

export interface LoadedPreferences {
  preferences: AppPreferences;
  error: string | null;
}

export function describeError(error: unknown, fallback: string): string {
  if (typeof error === "string" && error.trim().length > 0) {
    return error;
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

/** Full preference cache used by web previews and as a fast-start mirror in Tauri. */
export function readPreferencesCache(): AppPreferences {
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) {
      return normalizePreferences(undefined);
    }
    return normalizePreferences(JSON.parse(raw) as unknown);
  } catch {
    return normalizePreferences(undefined);
  }
}

export function writePreferencesCache(preferences: AppPreferences): void {
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Local cache failures are non-fatal; the Tauri store remains authoritative.
  }
  writeCachedTheme(preferences.theme);
}

export async function loadPreferencesFromBackend(): Promise<LoadedPreferences> {
  if (isTauriRuntime()) {
    try {
      const result = await invoke<unknown>("load_preferences");
      return { preferences: normalizePreferences(result), error: null };
    } catch (error) {
      return {
        preferences: normalizePreferences(undefined),
        error: describeError(error, "Preferences could not be loaded."),
      };
    }
  }

  return { preferences: readPreferencesCache(), error: null };
}

export async function savePreferencesToBackend(preferences: AppPreferences): Promise<void> {
  const normalized = normalizePreferences(preferences);
  if (isTauriRuntime()) {
    await invoke<AppPreferences>("save_preferences", { preferences: normalized });
    writePreferencesCache(normalized);
    return;
  }
  writePreferencesCache(normalized);
}
