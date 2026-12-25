import { waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();

import { resetPreferencesStoreForTests, usePreferencesStore } from "@/app/preferences-store";
import { useToastStore } from "@/app/toast-store";
import { loadPreferencesFromBackend, savePreferencesToBackend } from "@/lib/preferences";
import {
  DEFAULT_PREFERENCES,
  PREFERENCES_STORAGE_KEY,
  THEME_CACHE_KEY,
  normalizePreferences,
} from "@/lib/preferences-schema";

function enableTauriRuntime(): void {
  Object.defineProperty(window, "__TAURI_INTERNALS__", {
    configurable: true,
    value: { invoke: invokeMock },
  });
}

function disableTauriRuntime(): void {
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
}

describe("preferences IPC adapter", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  afterEach(() => {
    disableTauriRuntime();
  });

  it("uses localStorage and the theme cache in web preview mode without invoking Tauri", async () => {
    const preferences = normalizePreferences({ theme: "light", port: 9191, workspace: "demo" });
    await savePreferencesToBackend(preferences);

    expect(invokeMock).not.toHaveBeenCalled();
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? "{}")).toMatchObject({
      theme: "light",
      port: 9191,
      workspace: "demo",
    });
    expect(window.localStorage.getItem(THEME_CACHE_KEY)).toBe("light");

    const loaded = await loadPreferencesFromBackend();
    expect(loaded.error).toBeNull();
    expect(loaded.preferences).toEqual(preferences);
  });

  it("loads and normalizes Tauri preferences through the typed command", async () => {
    enableTauriRuntime();
    invokeMock.mockResolvedValueOnce({ theme: "light", port: 9321, workspace: "demo" });

    const loaded = await loadPreferencesFromBackend();

    expect(invokeMock).toHaveBeenCalledWith("load_preferences", {}, undefined);
    expect(loaded.error).toBeNull();
    expect(loaded.preferences).toMatchObject({
      theme: "light",
      port: 9321,
      workspace: "demo",
      inspectorWidth: 380,
      sidebarCollapsed: false,
    });
  });

  it("falls back to safe defaults and reports load failures", async () => {
    enableTauriRuntime();
    invokeMock.mockRejectedValueOnce("storage unavailable");

    const loaded = await loadPreferencesFromBackend();

    expect(loaded.preferences).toEqual(DEFAULT_PREFERENCES);
    expect(loaded.error).toBe("storage unavailable");
  });

  it("saves normalized preferences through Tauri before updating the cache mirror", async () => {
    enableTauriRuntime();
    invokeMock.mockResolvedValueOnce(undefined);

    await savePreferencesToBackend(normalizePreferences({ theme: "light", port: 9192 }));

    expect(invokeMock).toHaveBeenCalledWith(
      "save_preferences",
      {
        preferences: expect.objectContaining({
          schemaVersion: 3,
          theme: "light",
          port: 9192,
          revealSensitiveValues: true,
        }),
      },
      undefined,
    );
    expect(window.localStorage.getItem(THEME_CACHE_KEY)).toBe("light");
  });

  it("does not overwrite the cache mirror when a Tauri save fails", async () => {
    enableTauriRuntime();
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, "existing-cache");
    invokeMock.mockRejectedValueOnce("disk full");

    await expect(savePreferencesToBackend(normalizePreferences({ theme: "light" }))).rejects.toBe(
      "disk full",
    );

    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toBe("existing-cache");
    expect(window.localStorage.getItem(THEME_CACHE_KEY)).toBeNull();
  });

  it("surfaces load errors through the store without crashing", async () => {
    enableTauriRuntime();
    resetPreferencesStoreForTests();
    invokeMock.mockRejectedValueOnce("cannot read preferences");

    await usePreferencesStore.getState().hydrate();

    const state = usePreferencesStore.getState();
    expect(state.hydrated).toBe(true);
    expect(state.preferences).toEqual(DEFAULT_PREFERENCES);
    expect(state.persistenceError).toBe("cannot read preferences");
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
      title: "Preferences reset for this session",
      description: "cannot read preferences",
      variant: "error",
    });
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("keeps optimistic state, reports save failures and clears the error after recovery", async () => {
    enableTauriRuntime();
    resetPreferencesStoreForTests();
    invokeMock.mockResolvedValueOnce({ ...DEFAULT_PREFERENCES });
    await usePreferencesStore.getState().hydrate();

    invokeMock.mockRejectedValueOnce("disk full");
    usePreferencesStore.getState().update({ theme: "light" });

    expect(usePreferencesStore.getState().preferences.theme).toBe("light");
    await waitFor(() => {
      expect(usePreferencesStore.getState().persistenceError).toBe("disk full");
    });
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
      title: "Preferences were not saved",
      description: "disk full",
      variant: "error",
    });
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toBeNull();

    invokeMock.mockResolvedValueOnce(undefined);
    usePreferencesStore.getState().update({ theme: "dark" });
    await waitFor(() => {
      expect(usePreferencesStore.getState().persistenceError).toBeNull();
    });
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain('"theme":"dark"');
  });
});
