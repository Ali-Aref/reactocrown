import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { usePreferencesStore } from "@/app/preferences-store";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { PREFERENCES_STORAGE_KEY } from "@/lib/preferences-schema";
import { seedHydratedPreferences } from "@/test/helpers";
import { setSystemPrefersDark } from "@/test/match-media";
import { useEffect } from "react";
import { applyResolvedTheme } from "@/lib/theme";
import { useResolvedTheme } from "@/lib/use-resolved-theme";

function ThemeSync() {
  const resolved = useResolvedTheme();
  useEffect(() => {
    applyResolvedTheme(resolved);
  }, [resolved]);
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
  });

  it("shows About information and clear planned states for later categories", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    render(<SettingsPage />);

    await user.click(screen.getByRole("button", { name: "About" }));
    expect(screen.getByText("v0.1.0")).toBeInTheDocument();
    expect(screen.getByText(/Tauri v2/)).toBeInTheDocument();
    expect(screen.getByText(/Pending owner selection/)).toBeInTheDocument();
    expect(screen.getByText(/SIL OFL 1.1/)).toBeInTheDocument();

    for (const category of [
      { button: "General", title: "General arrives in Sprint 12" },
      { button: "Capture & performance", title: "Capture & performance arrives in Sprint 12" },
      { button: "Privacy & security", title: "Privacy & security arrives in Sprint 12" },
      { button: "Keyboard shortcuts", title: "Keyboard shortcuts arrives in Sprint 12" },
    ]) {
      const nav = screen.getByRole("navigation", { name: "Settings categories" });
      await user.click(within(nav).getByRole("button", { name: new RegExp(category.button) }));
      expect(screen.getByRole("heading", { name: category.title })).toBeInTheDocument();
    }
  });
});
