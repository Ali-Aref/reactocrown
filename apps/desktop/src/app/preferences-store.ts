import {
  describeError,
  loadPreferencesFromBackend,
  savePreferencesToBackend,
} from "@/lib/preferences";
import { normalizePreferences, type AppPreferences } from "@/lib/preferences-schema";
import { pushToast } from "@/app/toast-store";
import { applyResolvedTheme, resolveTheme, getSystemPrefersDark } from "@/lib/theme";
import { applyAppearance } from "@/lib/appearance";
import { create } from "zustand";

interface PreferencesState {
  preferences: AppPreferences;
  hydrated: boolean;
  persistenceError: string | null;
  hydrate: () => Promise<void>;
  update: (patch: Partial<AppPreferences>) => void;
}

let hydrateInFlight: Promise<void> | null = null;

export const usePreferencesStore = create<PreferencesState>((set, get) => ({
  preferences: normalizePreferences(undefined),
  hydrated: false,
  persistenceError: null,

  hydrate: () => {
    if (get().hydrated) {
      return Promise.resolve();
    }
    if (hydrateInFlight) {
      return hydrateInFlight;
    }

    hydrateInFlight = (async () => {
      const result = await loadPreferencesFromBackend();
      set({
        preferences: result.preferences,
        hydrated: true,
        persistenceError: result.error,
      });
      applyResolvedTheme(resolveTheme(result.preferences.theme, getSystemPrefersDark()));
      applyAppearance(result.preferences);
      if (result.error) {
        pushToast({
          title: "Preferences reset for this session",
          description: result.error,
          variant: "error",
        });
      }
    })().finally(() => {
      hydrateInFlight = null;
    });

    return hydrateInFlight;
  },

  update: (patch) => {
    const previous = get().preferences;
    const next = normalizePreferences({ ...previous, ...patch });
    set({ preferences: next });

    if (!get().hydrated) {
      return;
    }

    if (next.theme !== previous.theme) {
      applyResolvedTheme(resolveTheme(next.theme, getSystemPrefersDark()));
    }
    if (
      next.density !== previous.density ||
      next.fontSize !== previous.fontSize ||
      next.accent !== previous.accent
    ) {
      applyAppearance(next);
    }

    void savePreferencesToBackend(next)
      .then(() => {
        if (get().persistenceError) {
          set({ persistenceError: null });
        }
      })
      .catch((error: unknown) => {
        const message = describeError(error, "Preferences could not be saved.");
        set({ persistenceError: message });
        pushToast({
          title: "Preferences were not saved",
          description: message,
          variant: "error",
        });
      });
  },
}));

export function resetPreferencesStoreForTests(): void {
  hydrateInFlight = null;
  usePreferencesStore.setState({
    preferences: normalizePreferences(undefined),
    hydrated: false,
    persistenceError: null,
  });
}
