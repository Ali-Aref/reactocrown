import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createDesktopQueryClient } from "@/app/query-client";
import { Toaster } from "@/app/Toaster";
import { usePreferencesStore } from "@/app/preferences-store";
import { LogsPage } from "@/features/logs/LogsPage";
import { seedHydratedPreferences } from "@/test/helpers";

function renderLogsPage() {
  const queryClient = createDesktopQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <LogsPage />
      <Toaster />
    </QueryClientProvider>,
  );
}

function dataRows(): HTMLElement[] {
  const table = screen.getByTestId("logs-table");
  return within(table)
    .getAllByRole("row")
    .filter((row) => row.getAttribute("data-log-id") !== null);
}

function rowForText(text: string): HTMLElement {
  const row = screen.getByText(text).closest<HTMLElement>("[data-log-id]");
  if (!row) {
    throw new Error(`No log row found for ${text}`);
  }
  return row;
}

describe("LogsPage demo fixture", () => {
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
    expect(within(inspector).getByRole("button", { name: "Copy message" })).toBeEnabled();
    expect(within(inspector).getByRole("button", { name: "Copy stack" })).toBeEnabled();
    expect(within(inspector).getByRole("button", { name: "JSON" })).toBeEnabled();
  });

  it("filters by search, level and source, then clears all filters", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    renderLogsPage();

    expect(screen.getByRole("complementary", { name: "Log detail" })).toBeInTheDocument();

    const levelButton = (name: RegExp) =>
      within(screen.getByRole("group", { name: "Filter by log level" })).getByRole("button", {
        name,
      });
    await user.click(levelButton(/^Error/));
    expect(dataRows()).toHaveLength(2);
    expect(screen.getByRole("complementary", { name: "Log detail" })).toBeInTheDocument();

    await user.click(levelButton(/^Warning/));
    expect(dataRows()).toHaveLength(2);
    await waitFor(() => {
      expect(screen.queryByRole("complementary", { name: "Log detail" })).not.toBeInTheDocument();
    });
    expect(screen.getByText("PATCH /v1/cart/items/42 rejected with 422")).toBeInTheDocument();
    expect(screen.queryByText("GET /v1/catalog completed")).not.toBeInTheDocument();

    await user.click(
      screen.getByText("PATCH /v1/cart/items/42 rejected with 422").closest("tr, [data-log-id]")!,
    );
    expect(screen.getByRole("complementary", { name: "Log detail" })).toBeInTheDocument();
    const search = screen.getByRole("textbox", { name: "Search demo logs" });
    await user.type(search, "checkout");
    await waitFor(() => {
      expect(dataRows()).toHaveLength(1);
    });
    expect(screen.getByText("Fixture sync paused while demo checkout is open")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("complementary", { name: "Log detail" })).not.toBeInTheDocument();
    });

    await user.clear(search);
    await user.click(levelButton(/^All/));
    await user.click(screen.getByRole("combobox", { name: "Filter by source" }));
    await user.click(await screen.findByRole("option", { name: "api/client" }));
    expect(dataRows()).toHaveLength(3);
    const logsTable = within(screen.getByTestId("logs-table"));
    expect(logsTable.getByText("GET /v1/catalog completed")).toBeInTheDocument();
    expect(logsTable.getByText("POST /v1/orders/preview failed with 500")).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Log detail" })).not.toBeInTheDocument();

    await user.type(search, "no-such-entry");
    expect(screen.getByText("No logs match “no-such-entry”")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(dataRows()).toHaveLength(14);
    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    expect(screen.queryByRole("complementary", { name: "Log detail" })).not.toBeInTheDocument();
  });

  it("selects rows, copies message/stack/JSON, toggles wrap and closes the inspector with Escape", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    renderLogsPage();

    const targetRow = rowForText("Cart total recalculated");
    await user.click(targetRow);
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

    const wrapButton = screen.getByRole("button", { name: "Word wrap" });
    expect(wrapButton).toHaveAttribute("aria-pressed", "false");
    await user.click(wrapButton);
    expect(wrapButton).toHaveAttribute("aria-pressed", "true");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("complementary", { name: "Log detail" })).not.toBeInTheDocument();

    await user.click(screen.getByText("GET /v1/catalog completed").closest("[data-log-id]")!);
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
    expect(screen.getByTestId("logs-inspector").parentElement).toHaveClass("flex-col");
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

  it("disables demo export and clear controls with honest reasons", () => {
    seedHydratedPreferences({ workspace: "demo" });
    renderLogsPage();
    expect(screen.getByRole("button", { name: "Export logs" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Clear logs" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Pause live view" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Auto-scroll" })).toBeDisabled();
  });
});
