import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { usePreferencesStore } from "@/app/preferences-store";
import { useToastStore } from "@/app/toast-store";
import { PortField } from "@/features/connection/PortField";
import { PREFERENCES_STORAGE_KEY } from "@/lib/preferences-schema";
import { seedHydratedPreferences } from "@/test/helpers";

describe("PortField", () => {
  it("rejects invalid ports without persisting them", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ port: 9090 });
    render(<PortField />);

    const input = screen.getByLabelText("Listening port");
    await user.clear(input);
    await user.type(input, "80");
    await user.click(screen.getByRole("button", { name: "Save port" }));

    expect(screen.getByRole("alert")).toHaveTextContent("between 1024 and 65535");
    expect(usePreferencesStore.getState().preferences.port).toBe(9090);
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? "").not.toContain("9123");
  });

  it("saves a valid port locally and confirms with a toast", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ port: 9090 });
    render(<PortField />);

    const input = screen.getByLabelText("Listening port");
    await user.clear(input);
    await user.type(input, "9191");
    await user.click(screen.getByRole("button", { name: "Save port" }));

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(usePreferencesStore.getState().preferences.port).toBe(9191);
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain('"port":9191');
    expect(useToastStore.getState().toasts[0]?.title).toBe("Listening port saved as 9191");
  });

  it("supports the compact setup variant without saving unchanged values", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ port: 9090 });
    render(<PortField variant="compact" />);

    const input = screen.getByLabelText("Port");
    await user.clear(input);
    await user.type(input, "9222");
    await user.click(screen.getByRole("button", { name: "Save port" }));
    expect(usePreferencesStore.getState().preferences.port).toBe(9222);
    expect(screen.getByText("Saved locally", { exact: false })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save port" }));
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});
