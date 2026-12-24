import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { useToastStore } from "@/app/toast-store";
import { WelcomePage } from "@/features/welcome/WelcomePage";
import { PREFERENCES_STORAGE_KEY } from "@/lib/preferences-schema";
import { seedHydratedPreferences } from "@/test/helpers";

describe("WelcomePage", () => {
  it("shows the approved first-launch structure with honest browser-preview status", () => {
    seedHydratedPreferences({ workspace: "welcome" });
    render(<WelcomePage />);

    expect(screen.getByRole("heading", { name: "Connect your application" })).toBeInTheDocument();
    expect(screen.getByText("Take control of your runtime.")).toBeInTheDocument();
    expect(screen.getByText("Desktop app required")).toBeInTheDocument();
    expect(screen.getByText("Local server")).toBeInTheDocument();
    expect(screen.getByText("Pairing credential")).toBeInTheDocument();
    expect(
      screen.getByText(/Browser preview never starts a server or fabricates a credential/),
    ).toBeInTheDocument();
    expect(screen.getAllByText("ws://127.0.0.1:9090").length).toBeGreaterThan(0);
    expect(screen.getByText("Port 9090")).toBeInTheDocument();
    expect(screen.getByText("Loopback only")).toBeInTheDocument();
    expect(screen.getByText("Pairing steps")).toBeInTheDocument();
    expect(
      screen.getByText("ReactoCrown v0.1.0 · works offline · data stays on this machine"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Sprint 01/)).not.toBeInTheDocument();
  });

  it("does not include excluded Reactotron, insecure LAN instructions or emulated live status", () => {
    seedHydratedPreferences({ workspace: "welcome" });
    const { container } = render(<WelcomePage />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/reactotron/i);
    expect(text).not.toMatch(/same wi-fi/i);
    expect(text).not.toMatch(/check for updates/i);
    expect(text).toContain("Local-network connections are not available.");
    expect(text).not.toContain("10.0.2.2");
  });

  it("keeps the shown endpoint, adb command and client preview in sync with the saved port", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "welcome", port: 9090 });
    render(<WelcomePage />);

    const input = screen.getByLabelText("Port");
    await user.clear(input);
    await user.type(input, "9188");
    await user.click(screen.getByRole("button", { name: "Save port" }));

    expect(usePreferencesStore.getState().preferences.port).toBe(9188);
    expect(screen.getByText("Port 9188")).toBeInTheDocument();
    expect(screen.getAllByText("ws://127.0.0.1:9188").length).toBeGreaterThan(0);
    expect(screen.getAllByText("adb reverse tcp:9188 tcp:9188").length).toBeGreaterThan(0);
    expect(screen.getByText(/createReactoCrown/)).toBeInTheDocument();
    expect(screen.getAllByText(/<development pairing credential>/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/10\.0\.2\.2/)).not.toBeInTheDocument();
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain('"port":9188');
  });

  it("copies the loopback address and opens the demo workspace", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "welcome" });
    render(<WelcomePage />);

    const copyButtons = screen.getAllByRole("button", { name: /copy websocket address/i });
    await user.click(copyButtons[0]!);
    expect(await navigator.clipboard.readText()).toBe("ws://127.0.0.1:9090");
    expect(useToastStore.getState().toasts.at(-1)?.title).toBe("WebSocket address copied");

    await user.click(screen.getByRole("button", { name: "Open demo workspace" }));
    expect(useRouteStore.getState().route).toBe("logs");
    expect(usePreferencesStore.getState().preferences.workspace).toBe("demo");
  });
});
