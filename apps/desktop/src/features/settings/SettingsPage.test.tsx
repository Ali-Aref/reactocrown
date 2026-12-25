import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { desktopQueryClient } from "@/app/query-client";
import { usePreferencesStore } from "@/app/preferences-store";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { PREFERENCES_STORAGE_KEY } from "@/lib/preferences-schema";
import { seedHydratedPreferences } from "@/test/helpers";
import { setSystemPrefersDark } from "@/test/match-media";
import { useEffect } from "react";
import { applyResolvedTheme } from "@/lib/theme";
import { applyAppearance } from "@/lib/appearance";
import { useResolvedTheme } from "@/lib/use-resolved-theme";

function ThemeSync() {
  const resolved = useResolvedTheme();
  const preferences = usePreferencesStore((state) => state.preferences);
  useEffect(() => {
    applyResolvedTheme(resolved);
  }, [resolved]);
  useEffect(() => {
    applyAppearance(preferences);
  }, [preferences]);
  return null;
}

describe("SettingsPage", () => {
  it("switches between dark, light and system themes with live OS updates", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ theme: "dark", workspace: "demo" });
    const { unmount } = render(
      <>
        <ThemeSync />
        <SettingsPage />
      </>,
    );

    const darkButton = screen.getByRole("button", { name: /^Dark/ });
    const lightButton = screen.getByRole("button", { name: /^Light/ });
    const systemButton = screen.getByRole("button", { name: /^System/ });
    expect(darkButton).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("dark active")).toBeInTheDocument();

    await user.click(lightButton);
    expect(usePreferencesStore.getState().preferences.theme).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(lightButton).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("light active")).toBeInTheDocument();
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain('"theme":"light"');

    await user.click(systemButton);
    expect(usePreferencesStore.getState().preferences.theme).toBe("system");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(systemButton).toHaveAttribute("aria-pressed", "true");

    act(() => {
      setSystemPrefersDark(true);
    });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(screen.getByText("dark active")).toBeInTheDocument();

    act(() => {
      setSystemPrefersDark(false);
    });
    expect(document.documentElement.dataset.theme).toBe("light");
    unmount();
  });

  it("persists sidebar, inspector position and inspector size preferences", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    render(<SettingsPage />);

    const sidebarSwitch = screen.getByRole("switch", { name: "Collapse sidebar" });
    expect(sidebarSwitch).toHaveAttribute("aria-checked", "false");
    await user.click(sidebarSwitch);
    expect(sidebarSwitch).toHaveAttribute("aria-checked", "true");
    expect(usePreferencesStore.getState().preferences.sidebarCollapsed).toBe(true);

    await user.click(screen.getByRole("combobox", { name: "Inspector position" }));
    await user.click(await screen.findByRole("option", { name: "Bottom panel" }));
    expect(usePreferencesStore.getState().preferences.inspectorPosition).toBe("bottom");

    act(() => {
      usePreferencesStore.getState().update({ inspectorWidth: 520, inspectorHeight: 400 });
    });
    expect(screen.getByText(/Right width 520 px/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reset size" }));
    expect(usePreferencesStore.getState().preferences.inspectorWidth).toBe(380);
    expect(usePreferencesStore.getState().preferences.inspectorHeight).toBe(300);
  });

  it("changes density and font size, applies them to the root and persists them", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    render(<SettingsPage />);

    await user.click(screen.getByRole("combobox", { name: "Interface density" }));
    await user.click(await screen.findByRole("option", { name: "Compact" }));
    expect(usePreferencesStore.getState().preferences.density).toBe("compact");
    expect(document.documentElement.dataset.density).toBe("compact");
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain('"density":"compact"');

    await user.click(screen.getByRole("combobox", { name: "Font size" }));
    await user.click(await screen.findByRole("option", { name: "Large" }));
    expect(usePreferencesStore.getState().preferences.fontSize).toBe("large");
    expect(document.documentElement.dataset.fontSize).toBe("large");
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain('"fontSize":"large"');

    expect(screen.getByText("Teal (locked)")).toBeInTheDocument();
  });

  it("changes startup, launch and shortcut preferences", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    render(<SettingsPage />);

    const nav = screen.getByRole("navigation", { name: "Settings categories" });
    await user.click(within(nav).getByRole("button", { name: /General/ }));
    expect(screen.getByRole("heading", { name: "General" })).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Startup workspace" }));
    await user.click(await screen.findByRole("option", { name: "Demo workspace (fictional)" }));
    expect(usePreferencesStore.getState().preferences.startupWorkspace).toBe("demo");

    const autoStart = screen.getByRole("switch", { name: "Start local server on launch" });
    await user.click(autoStart);
    expect(autoStart).toHaveAttribute("aria-checked", "false");
    expect(usePreferencesStore.getState().preferences.autoStartServer).toBe(false);

    await user.click(screen.getByRole("switch", { name: "Reopen previous session" }));
    expect(usePreferencesStore.getState().preferences.reopenPreviousSession).toBe(true);

    await user.click(within(nav).getByRole("button", { name: /Keyboard shortcuts/ }));
    await user.click(screen.getByRole("combobox", { name: "Command palette shortcut" }));
    const paletteOptions = await screen.findAllByRole("option");
    const pOption = paletteOptions.find((option) => option.textContent?.endsWith("P"));
    expect(pOption).toBeDefined();
    await user.click(pOption!);
    expect(usePreferencesStore.getState().preferences.shortcutPalette).toBe("p");
    await user.click(screen.getByRole("switch", { name: "Enable keyboard shortcuts" }));
    expect(usePreferencesStore.getState().preferences.shortcutsEnabled).toBe(false);
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain(
      '"shortcutsEnabled":false',
    );
  });

  it("edits the saved connection port and shows the derived WebSocket address", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo", port: 9090 });
    render(<SettingsPage />);

    await user.click(screen.getByRole("button", { name: "Connection" }));
    expect(screen.getByRole("heading", { name: "Connection" })).toBeInTheDocument();
    expect(screen.getByText("ws://127.0.0.1:9090", { selector: "code" })).toBeInTheDocument();

    const input = screen.getByLabelText("Listening port");
    await user.clear(input);
    await user.type(input, "9244");
    await user.click(screen.getByRole("button", { name: "Save port" }));
    expect(usePreferencesStore.getState().preferences.port).toBe(9244);
    expect(screen.getByText("ws://127.0.0.1:9244", { selector: "code" })).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Credential lifetime" }));
    await user.click(await screen.findByRole("option", { name: "60 minutes" }));
    expect(usePreferencesStore.getState().preferences.pairingTtlMinutes).toBe(60);
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
  });

  it("applies capture and retention limits with validation", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    render(<SettingsPage />);

    const nav = screen.getByRole("navigation", { name: "Settings categories" });
    await user.click(within(nav).getByRole("button", { name: /Capture & performance/ }));
    expect(screen.getByRole("heading", { name: "Capture & performance" })).toBeInTheDocument();

    const payloadInput = screen.getByLabelText("Maximum structured payload");
    await user.clear(payloadInput);
    await user.type(payloadInput, "12");
    await user.click(screen.getByRole("button", { name: "Apply Maximum structured payload" }));
    expect(usePreferencesStore.getState().preferences.maxPayloadKb).toBe(12);

    const retentionInput = screen.getByLabelText("Retention window");
    await user.clear(retentionInput);
    await user.type(retentionInput, "9");
    await user.click(screen.getByRole("button", { name: "Apply Retention window" }));
    expect(usePreferencesStore.getState().preferences.retentionDays).toBe(9);

    const logsInput = screen.getByLabelText("Maximum logs per session");
    await user.clear(logsInput);
    await user.type(logsInput, "5");
    await user.click(screen.getByRole("button", { name: "Apply Maximum logs per session" }));
    expect(screen.getByRole("alert")).toHaveTextContent("between 100 and 1000000");

    await user.click(screen.getByRole("switch", { name: "Allow request/response body capture" }));
    expect(usePreferencesStore.getState().preferences.allowNetworkBodyCapture).toBe(false);
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain(
      '"allowNetworkBodyCapture":false',
    );
  });

  it("shows sensitive values by default and toggles redaction from Privacy settings", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    const clearSpy = vi.spyOn(desktopQueryClient, "clear");
    render(<SettingsPage />);

    const nav = screen.getByRole("navigation", { name: "Settings categories" });
    await user.click(within(nav).getByRole("button", { name: /Privacy & security/ }));
    const reveal = screen.getByRole("switch", { name: "Show sensitive values" });
    expect(reveal).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("Inactive while Show sensitive values is on")).toBeInTheDocument();

    await user.click(reveal);
    expect(reveal).toHaveAttribute("aria-checked", "false");
    expect(usePreferencesStore.getState().preferences.revealSensitiveValues).toBe(false);
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain(
      '"revealSensitiveValues":false',
    );
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Active in the SDK and engine")).toBeInTheDocument();
    clearSpy.mockRestore();
  });

  it("saves custom redaction rules and shows built-in privacy protections", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    render(<SettingsPage />);

    const nav = screen.getByRole("navigation", { name: "Settings categories" });
    await user.click(within(nav).getByRole("button", { name: /Privacy & security/ }));
    expect(screen.getByRole("heading", { name: "Privacy & security" })).toBeInTheDocument();
    expect(screen.getByText(/Authorization, Cookie, Set-Cookie, X-API-Key/)).toBeInTheDocument();

    const fields = screen.getByLabelText("Additional sensitive fields");
    await user.type(fields, "customerEmail{enter}accountNumber");
    await user.click(screen.getByRole("button", { name: "Save additional sensitive fields" }));
    expect(usePreferencesStore.getState().preferences.redactionFields).toEqual([
      "customerEmail",
      "accountNumber",
    ]);

    const endpoints = screen.getByLabelText("Excluded endpoints");
    await user.type(endpoints, "/v1/health");
    await user.click(screen.getByRole("button", { name: "Save excluded endpoints" }));
    expect(usePreferencesStore.getState().preferences.excludedEndpoints).toEqual(["/v1/health"]);

    expect(screen.getByRole("button", { name: "Delete all local data" })).toBeDisabled();
  });

  it("shows About information, licenses and active categories without planned placeholders", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    render(<SettingsPage />);

    await user.click(screen.getByRole("button", { name: "About" }));
    expect(screen.getByText("v0.1.0")).toBeInTheDocument();
    expect(screen.getAllByText(/Tauri v2/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("MIT License").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/SIL Open Font License 1.1/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Sprint 12/).length).toBeGreaterThan(0);
    expect(screen.getByText("Open-source licenses")).toBeInTheDocument();

    const nav = screen.getByRole("navigation", { name: "Settings categories" });
    for (const category of [
      "General",
      "Appearance",
      "Connection",
      "Capture & performance",
      "Privacy & security",
      "Keyboard shortcuts",
      "About",
    ]) {
      await user.click(within(nav).getByRole("button", { name: new RegExp(category) }));
      expect(screen.queryByText(/arrives in Sprint/i)).not.toBeInTheDocument();
    }
  });
});
