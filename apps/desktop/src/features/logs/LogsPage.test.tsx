import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Toaster } from "@/app/Toaster";
import { usePreferencesStore } from "@/app/preferences-store";
import { LogsPage } from "@/features/logs/LogsPage";
import { DEMO_LOGS } from "@/features/demo/demo-data";
import { seedHydratedPreferences } from "@/test/helpers";

function renderLogsPage() {
  return render(
    <>
      <LogsPage />
      <Toaster />
    </>,
  );
}

function dataRows(): HTMLElement[] {
  const table = screen.getByTestId("logs-table");
  return within(table)
    .getAllByRole("row")
    .filter((row) => row.querySelector("td") !== null);
}

describe("LogsPage demo shell", () => {
  it("renders the Figma-derived header, toolbar, filters, table and selected detail", () => {
    seedHydratedPreferences({ workspace: "demo" });
    renderLogsPage();

    expect(screen.getByRole("heading", { name: "Logs" })).toBeInTheDocument();
    expect(screen.getByText("Demo fixture")).toBeInTheDocument();
    expect(screen.getByText(/Fixture preview · no live capture/)).toBeInTheDocument();
    expect(screen.getByText(/14 fixture logs · 2 errors · 2 warnings/)).toBeInTheDocument();
    expect(dataRows()).toHaveLength(14);

    const levelFilters = screen.getByRole("group", { name: "Filter by log level" });
    for (const label of ["All", "Trace", "Debug", "Info", "Warning", "Error"]) {
      expect(
        within(levelFilters).getByRole("button", { name: new RegExp(`^${label}`) }),
      ).toBeInTheDocument();
    }
    expect(within(levelFilters).getByRole("button", { name: /^All/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const inspector = screen.getByRole("complementary", { name: "Log detail" });
    expect(
      within(inspector).getByText("POST /v1/orders/preview failed with 500"),
    ).toBeInTheDocument();
    expect(within(inspector).getAllByText("error").length).toBeGreaterThan(0);
    expect(
      within(inspector).getByText(/Error: Demo order preview rejected by fixture API/),
    ).toBeInTheDocument();
    expect(within(inspector).getByTestId("json-view")).toHaveTextContent("DEMO_FIXTURE_FAILURE");
    expect(within(inspector).getByRole("button", { name: "Copy message" })).toBeInTheDocument();
    expect(within(inspector).getByRole("button", { name: "Copy stack" })).toBeInTheDocument();
    expect(within(inspector).getByRole("button", { name: "JSON" })).toBeInTheDocument();
  });

  it("filters by search, level and source, then clears all filters", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    renderLogsPage();

    const levelFilters = screen.getByRole("group", { name: "Filter by log level" });
    expect(screen.getByRole("complementary", { name: "Log detail" })).toBeInTheDocument();

    // The default selected error row stays visible while the Error filter is active.
    await user.click(within(levelFilters).getByRole("button", { name: /^Error/ }));
    expect(dataRows()).toHaveLength(2);
    expect(screen.getByRole("complementary", { name: "Log detail" })).toBeInTheDocument();

    // Switching to Warning hides the selected error row and closes its inspector.
    await user.click(within(levelFilters).getByRole("button", { name: /^Warning/ }));
    expect(dataRows()).toHaveLength(2);
    expect(screen.queryByRole("complementary", { name: "Log detail" })).not.toBeInTheDocument();
    expect(screen.getByText("PATCH /v1/cart/items/42 rejected with 422")).toBeInTheDocument();
    expect(screen.queryByText("GET /v1/catalog completed")).not.toBeInTheDocument();

    // Selecting a visible row reopens the inspector until a search hides it again.
    await user.click(screen.getByText("PATCH /v1/cart/items/42 rejected with 422").closest("tr")!);
    expect(screen.getByRole("complementary", { name: "Log detail" })).toBeInTheDocument();
    const search = screen.getByRole("textbox", { name: "Search demo logs" });
    await user.type(search, "checkout");
    expect(dataRows()).toHaveLength(1);
    expect(screen.getByText("Fixture sync paused while demo checkout is open")).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Log detail" })).not.toBeInTheDocument();

    await user.clear(search);
    await user.click(within(levelFilters).getByRole("button", { name: /^All/ }));
    await user.click(screen.getByRole("combobox", { name: "Filter by source" }));
    await user.click(await screen.findByRole("option", { name: "api/client" }));
    expect(dataRows()).toHaveLength(3);
    const logsTable = within(screen.getByTestId("logs-table"));
    expect(logsTable.getByText("GET /v1/catalog completed")).toBeInTheDocument();
    expect(logsTable.getByText("POST /v1/orders/preview failed with 500")).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Log detail" })).not.toBeInTheDocument();

    await user.type(search, "no-such-entry");
    expect(screen.getByText("No demo logs match these filters")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(dataRows()).toHaveLength(DEMO_LOGS.length);
    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    expect(screen.queryByRole("complementary", { name: "Log detail" })).not.toBeInTheDocument();
  });

  it("selects rows, copies message/stack/JSON and closes the inspector with Escape", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    renderLogsPage();

    const targetRow = screen.getByText("Cart total recalculated").closest("tr");
    expect(targetRow).not.toBeNull();
    await user.click(targetRow!);
    const inspector = screen.getByRole("complementary", { name: "Log detail" });
    expect(within(inspector).getByText("Cart total recalculated")).toBeInTheDocument();
    expect(within(inspector).getByTestId("json-view")).toHaveTextContent("previousTotal");
    expect(within(inspector).getByRole("button", { name: "Copy stack" })).toBeDisabled();
    expect(within(inspector).getByRole("button", { name: "Copy message" })).toBeEnabled();

    await user.click(within(inspector).getByRole("button", { name: "Copy message" }));
    expect(await navigator.clipboard.readText()).toBe("Cart total recalculated");
    expect(screen.getByText("Message copied")).toBeInTheDocument();

    await user.click(within(inspector).getByRole("button", { name: "JSON" }));
    expect(await navigator.clipboard.readText()).toContain('"nextTotal": 38');
    expect(screen.getByText("JSON copied")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("complementary", { name: "Log detail" })).not.toBeInTheDocument();

    await user.click(screen.getByText("GET /v1/catalog completed"));
    expect(screen.getByRole("complementary", { name: "Log detail" })).toBeInTheDocument();
  });

  it("docks the inspector bottom and persists keyboard-resized dimensions", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    renderLogsPage();

    const separator = screen.getByRole("separator", { name: "Resize inspector" });
    fireEvent.keyDown(separator, { key: "ArrowLeft" });
    expect(separator).toHaveAttribute("aria-valuenow", "396");
    expect(usePreferencesStore.getState().preferences.inspectorWidth).toBe(396);

    await user.click(screen.getByRole("button", { name: "Dock inspector to bottom" }));
    expect(usePreferencesStore.getState().preferences.inspectorPosition).toBe("bottom");
    expect(screen.getByRole("separator", { name: "Resize inspector" })).toHaveAttribute(
      "aria-orientation",
      "horizontal",
    );
    fireEvent.keyDown(screen.getByRole("separator", { name: "Resize inspector" }), {
      key: "ArrowUp",
    });
    expect(usePreferencesStore.getState().preferences.inspectorHeight).toBe(316);

    await user.click(screen.getByRole("button", { name: "Close inspector" }));
    expect(screen.queryByRole("complementary", { name: "Log detail" })).not.toBeInTheDocument();
  });
});
