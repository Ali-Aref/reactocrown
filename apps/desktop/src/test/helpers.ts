import { usePreferencesStore } from "@/app/preferences-store";
import {
  PREFERENCES_STORAGE_KEY,
  normalizePreferences,
  type AppPreferences,
} from "@/lib/preferences-schema";

/** Sets the preferences store as already hydrated for focused component tests. */
export function seedHydratedPreferences(overrides: Partial<AppPreferences> = {}): void {
  usePreferencesStore.setState({
    preferences: normalizePreferences({ ...normalizePreferences(undefined), ...overrides }),
    hydrated: true,
    persistenceError: null,
  });
}

/** Seeds the web/localStorage preference source used by full App tests. */
export function writeStoredPreferences(overrides: Partial<AppPreferences> = {}): AppPreferences {
  const preferences = normalizePreferences({ ...normalizePreferences(undefined), ...overrides });
  window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
  return preferences;
}
