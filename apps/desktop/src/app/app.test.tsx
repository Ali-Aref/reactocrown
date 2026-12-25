import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { resetPreferencesStoreForTests, usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { App } from "@/app/App";
import { PREFERENCES_STORAGE_KEY } from "@/lib/preferences-schema";
import { writeStoredPreferences } from "@/test/helpers";
import { setSystemPrefersDark } from "@/test/match-media";

async function renderDemoApp(): Promise<ReturnType<typeof render>> {
  writeStoredPreferences({ workspace: "demo" });
  const result = render(<App />);
  await screen.findByRole("heading", { name: "Logs" });
  return result;
}

describe("ReactoCrown app integration", () => {
  it("starts at first launch, hides workspace chrome and opens the labeled demo workspace", async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByRole("heading", { name: "Connect your application" });
    expect(screen.getByText("First run")).toBeInTheDocument();
    expect(screen.getByText("Local-first · no account required")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Sections" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Status bar")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open demo workspace" }));
    await screen.findByRole("heading", { name: "Logs" });

    const sidebar = screen.getByRole("complementary", { name: "Primary navigation" });
    for (const label of [
      "Overview",
      "Logs",
      "Network Requests",
      "State",
      "Storage",
      "Queries",
      "Navigation",
      "Commands",
      "Sessions",
      "Settings",
    ]) {
      expect(
        within(sidebar).getByRole("link", { name: new RegExp(`^${label}`) }),
      ).toBeInTheDocument();
    }
    expect(within(sidebar).getByRole("link", { name: /^Logs/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByLabelText("Status bar")).toBeInTheDocument();
    expect(screen.getAllByText(/Demo fixture/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/fictional/i).length).toBeGreaterThan(0);
    expect(usePreferencesStore.getState().preferences.workspace).toBe("demo");
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain('"workspace":"demo"');

    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/reactotron/i);
    expect(text).not.toMatch(/image overlay/i);
    expect(text).not.toMatch(/storybook/i);
    expect(text).not.toMatch(/\btimeline\b/i);
  });

  it("describes an empty workspace in the device dialog on first launch", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "Connect your application" });

    await user.keyboard("{Control>}k{/Control}");
    const paletteInput = await screen.findByRole("combobox", { name: "Search commands" });
    await user.type(paletteInput, "devices connection");
    await user.keyboard("{Enter}");

    const dialog = await screen.findByRole("dialog", { name: "Devices & connection" });
    expect(within(dialog).getByText("No workspace open")).toBeInTheDocument();
    expect(
      within(dialog).queryByText("Ledger Lantern (Demo) · Pixel 8 Emulator (fictional)"),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: "Connection setup" }),
    ).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Open demo workspace" }));
    await screen.findByRole("heading", { name: "Logs" });
    expect(screen.getByRole("complementary", { name: "Primary navigation" })).toBeInTheDocument();
  });

  it("keeps Logs and Network Requests as separate primary routes", async () => {
    const user = userEvent.setup();
    await renderDemoApp();

    const sidebar = screen.getByRole("complementary", { name: "Primary navigation" });
    await user.click(within(sidebar).getByRole("link", { name: /^Network Requests/ }));
    await screen.findByRole("heading", { name: "Network Requests" });
    expect(screen.getByTestId("network-table")).toBeInTheDocument();
    expect(screen.queryByTestId("logs-table")).not.toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: /^Network Requests/ })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await user.click(within(sidebar).getByRole("link", { name: /^Logs/ }));
    await screen.findByRole("heading", { name: "Logs" });
    expect(screen.getByTestId("logs-table")).toBeInTheDocument();
    expect(screen.queryByTestId("network-table")).not.toBeInTheDocument();
  });

  it("opens the complete State inspector route with the fictional demo fixture", async () => {
    const user = userEvent.setup();
    await renderDemoApp();
    const sidebar = screen.getByRole("complementary", { name: "Primary navigation" });
    await user.click(within(sidebar).getByRole("link", { name: /^State/ }));
    await screen.findByRole("heading", { name: "State", level: 1 });
    expect(screen.getByTestId("state-inspector")).toBeInTheDocument();
    expect(screen.getAllByText(/Demo fixture/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/not-yet-implemented/i)).not.toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: /^State/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("opens the complete Storage inspector route with the fictional demo fixture", async () => {
    const user = userEvent.setup();
    await renderDemoApp();
    const sidebar = screen.getByRole("complementary", { name: "Primary navigation" });
    await user.click(within(sidebar).getByRole("link", { name: /^Storage/ }));
    await screen.findByRole("heading", { name: "Storage", level: 1 });
    expect(screen.getByTestId("storage-inspector")).toBeInTheDocument();
    expect(screen.getByTestId("storage-table")).toBeInTheDocument();
    expect(screen.getAllByText(/Demo fixture/).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Add storage key" })).toBeDisabled();
    expect(screen.queryByText(/not-yet-implemented/i)).not.toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: /^Storage/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("opens the complete Queries inspector route with the fictional demo fixture", async () => {
    const user = userEvent.setup();
    await renderDemoApp();
    const sidebar = screen.getByRole("complementary", { name: "Primary navigation" });
    await user.click(within(sidebar).getByRole("link", { name: /^Queries/ }));
    await screen.findByRole("heading", { name: "Queries", level: 1 });
    expect(screen.getByTestId("queries-table")).toBeInTheDocument();
    expect(screen.getAllByText(/Demo fixture/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/fictional TanStack Query cache/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/not-yet-implemented/i)).not.toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: /^Queries/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("opens the complete Navigation inspector route with the fictional demo fixture", async () => {
    const user = userEvent.setup();
    await renderDemoApp();
    const sidebar = screen.getByRole("complementary", { name: "Primary navigation" });
    await user.click(within(sidebar).getByRole("link", { name: /^Navigation/ }));
    await screen.findByRole("heading", { name: "Navigation", level: 1 });
    expect(screen.getByTestId("navigation-tree")).toBeInTheDocument();
    expect(screen.getAllByText(/Demo fixture/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/fictional Expo Router hierarchy/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/not-yet-implemented/i)).not.toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: /^Navigation/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("opens the complete Commands route with the fictional demo fixture", async () => {
    const user = userEvent.setup();
    await renderDemoApp();
    const sidebar = screen.getByRole("complementary", { name: "Primary navigation" });
    await user.click(within(sidebar).getByRole("link", { name: /^Commands/ }));
    await screen.findByRole("heading", { name: "Commands", level: 1 });
    expect(screen.getByTestId("commands-list")).toBeInTheDocument();
    expect(screen.getAllByText(/Demo fixture/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/fictional registered commands/).length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: "Execute Reset fictional state from list" }),
    ).toBeDisabled();
    expect(screen.queryByText(/not-yet-implemented/i)).not.toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: /^Commands/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("opens the complete Sessions library route with the fictional demo fixture", async () => {
    const user = userEvent.setup();
    await renderDemoApp();
    const sidebar = screen.getByRole("complementary", { name: "Primary navigation" });
    await user.click(within(sidebar).getByRole("link", { name: /^Sessions/ }));
    await screen.findByRole("heading", { name: "Sessions", level: 1 });
    expect(screen.getByTestId("sessions-table")).toBeInTheDocument();
    expect(screen.getAllByText(/Demo fixture/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/fictional/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Import session archive" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete Checkout smoke run" })).toBeDisabled();
    expect(screen.queryByText(/not-yet-implemented/i)).not.toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: /^Sessions/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("opens the device dialog and switches workspaces without losing the persisted workspace", async () => {
    const user = userEvent.setup();
    await renderDemoApp();

    await user.click(screen.getByRole("button", { name: "Open devices and connection" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Devices & connection" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/generates a development pairing credential/),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("No live devices connected")).toBeInTheDocument();
    expect(within(dialog).getByText("Local server runs in the desktop app")).toBeInTheDocument();
    expect(within(dialog).getByText("ws://127.0.0.1:9090")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Connection setup" }));
    await screen.findByRole("heading", { name: "Connect your application" });
    expect(
      screen.queryByRole("complementary", { name: "Primary navigation" }),
    ).not.toBeInTheDocument();
    expect(usePreferencesStore.getState().preferences.workspace).toBe("welcome");
    expect(window.location.hash).toBe("#/welcome");
  });

  it("persists theme, sidebar and layout preferences across a simulated restart", async () => {
    const user = userEvent.setup();
    const { unmount } = await renderDemoApp();

    const sidebar = screen.getByRole("complementary", { name: "Primary navigation" });
    await user.click(within(sidebar).getByRole("link", { name: /^Settings/ }));
    await screen.findByRole("heading", { name: "Settings", level: 1 });

    await user.click(screen.getByRole("button", { name: /^Light/ }));
    await user.click(screen.getByRole("switch", { name: "Collapse sidebar" }));
    await user.click(screen.getByRole("combobox", { name: "Inspector position" }));
    await user.click(await screen.findByRole("option", { name: "Bottom panel" }));

    expect(document.documentElement.dataset.theme).toBe("light");
    expect(usePreferencesStore.getState().preferences).toMatchObject({
      theme: "light",
      sidebarCollapsed: true,
      inspectorPosition: "bottom",
    });

    const stored = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    expect(stored).toContain('"theme":"light"');
    expect(stored).toContain('"sidebarCollapsed":true');
    expect(stored).toContain('"inspectorPosition":"bottom"');

    unmount();
    resetPreferencesStoreForTests();
    useRouteStore.setState({ route: "welcome" });
    window.history.replaceState(null, "", "/");
    document.documentElement.dataset.theme = "dark";

    render(<App />);
    await screen.findByRole("heading", { name: "Logs" });
    expect(document.documentElement.dataset.theme).toBe("light");

    const restartedSidebar = screen.getByRole("complementary", { name: "Primary navigation" });
    expect(within(restartedSidebar).queryByText("Network Requests")).not.toBeInTheDocument();
    expect(
      within(restartedSidebar).getByRole("button", { name: "Expand sidebar" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "Log detail" })).toBeInTheDocument();
    expect(screen.getByRole("separator", { name: "Resize inspector" })).toHaveAttribute(
      "aria-orientation",
      "horizontal",
    );

    await user.click(within(restartedSidebar).getByRole("button", { name: "Expand sidebar" }));
    expect(within(restartedSidebar).getByText("Network Requests")).toBeInTheDocument();
    expect(usePreferencesStore.getState().preferences.sidebarCollapsed).toBe(false);
  });

  it("honors the configured startup workspace and customized shortcuts", async () => {
    const user = userEvent.setup();
    writeStoredPreferences({
      workspace: "demo",
      startupWorkspace: "welcome",
      shortcutPalette: "p",
      shortcutSidebar: "s",
    });
    const { unmount } = render(<App />);
    await screen.findByRole("heading", { name: "Connect your application" });
    unmount();

    resetPreferencesStoreForTests();
    useRouteStore.setState({ route: "welcome" });
    window.history.replaceState(null, "", "/");
    writeStoredPreferences({
      workspace: "demo",
      startupWorkspace: "demo",
      shortcutPalette: "p",
      shortcutSidebar: "s",
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Logs" });

    await user.keyboard("{Control>}k{/Control}");
    expect(screen.queryByRole("combobox", { name: "Search commands" })).not.toBeInTheDocument();
    await user.keyboard("{Control>}p{/Control}");
    expect(await screen.findByRole("combobox", { name: "Search commands" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.keyboard("{Control>}s{/Control}");
    expect(usePreferencesStore.getState().preferences.sidebarCollapsed).toBe(true);
  });

  it("supports the keyboard workflow, command palette and live system theme changes", async () => {
    const user = userEvent.setup();
    await renderDemoApp();

    await user.keyboard("{Control>}k{/Control}");
    const paletteInput = await screen.findByRole("combobox", { name: "Search commands" });
    expect(paletteInput).toHaveFocus();
    await user.type(paletteInput, "network requests");
    const option = await screen.findByRole("option", { name: /Network Requests/ });
    expect(option).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Enter}");
    await screen.findByRole("heading", { name: "Network Requests" });
    expect(screen.queryByRole("combobox", { name: "Search commands" })).not.toBeInTheDocument();

    await user.keyboard("{Control>}2{/Control}");
    await screen.findByRole("heading", { name: "Logs" });
    await user.keyboard("{Control>}f{/Control}");
    expect(screen.getByRole("textbox", { name: "Search demo logs" })).toHaveFocus();

    const { fireEvent } = await import("@testing-library/react");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("complementary", { name: "Log detail" })).not.toBeInTheDocument();

    await user.keyboard("{Control>}b{/Control}");
    expect(usePreferencesStore.getState().preferences.sidebarCollapsed).toBe(true);
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
    expect(
      screen.getByRole("status", { name: "Server: desktop app required · Port 9090" }),
    ).toBeInTheDocument();
    await user.keyboard("{Control>}b{/Control}");
    expect(usePreferencesStore.getState().preferences.sidebarCollapsed).toBe(false);
    expect(
      screen.queryByRole("status", { name: "Server: desktop app required · Port 9090" }),
    ).not.toBeInTheDocument();

    await user.keyboard("{Control>}1{/Control}");
    await screen.findByRole("heading", { name: "Overview" });
    expect(screen.getByText("Total logs")).toBeInTheDocument();
    expect(screen.getByText("Demo fixture")).toBeInTheDocument();
    expect(screen.queryByTestId("logs-table")).not.toBeInTheDocument();
    await user.keyboard("{Control>}3{/Control}");
    await screen.findByRole("heading", { name: "Network Requests" });

    await user.click(screen.getByRole("button", { name: /Open command palette/ }));
    const secondPalette = await screen.findByRole("combobox", { name: "Search commands" });
    await user.type(secondPalette, "theme system");
    await user.click(await screen.findByRole("option", { name: "Theme: System" }));
    expect(usePreferencesStore.getState().preferences.theme).toBe("system");
    expect(document.documentElement.dataset.theme).toBe("light");

    act(() => {
      setSystemPrefersDark(true);
    });
    expect(document.documentElement.dataset.theme).toBe("dark");

    await user.keyboard("{Control>}k{/Control}");
    const thirdPalette = await screen.findByRole("combobox", { name: "Search commands" });
    await user.type(thirdPalette, "zzz-no-such-command");
    expect(screen.getByText("No matching commands")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("combobox", { name: "Search commands" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open devices and connection" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Connection setup" }));
    await screen.findByRole("heading", { name: "Connect your application" });
    await user.keyboard("{Control>}f{/Control}");
    expect(await screen.findByRole("combobox", { name: "Search commands" })).toBeInTheDocument();
  });
});
