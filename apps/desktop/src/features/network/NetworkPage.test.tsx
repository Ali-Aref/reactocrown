import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createDesktopQueryClient } from "@/app/query-client";
import { Toaster } from "@/app/Toaster";
import { NetworkPage } from "@/features/network/NetworkPage";
import { NETWORK_TABLE_STORAGE_KEY } from "@/features/network/network-table-preferences";
import { seedHydratedPreferences } from "@/test/helpers";

function renderNetworkPage() {
  const queryClient = createDesktopQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <NetworkPage />
      <Toaster />
    </QueryClientProvider>,
  );
}

function dataRows(): HTMLElement[] {
  const table = screen.getByTestId("network-table");
  return Array.from(table.querySelectorAll<HTMLElement>("[data-request-id]"));
}

describe("NetworkPage demo fixture", () => {
  it("renders the approved summary, table and default failed request detail", () => {
    seedHydratedPreferences({ workspace: "demo" });
    renderNetworkPage();

    expect(screen.getByRole("heading", { name: "Network Requests" })).toBeInTheDocument();
    expect(screen.getByText("Demo fixture")).toBeInTheDocument();
    expect(dataRows()).toHaveLength(10);

    const summary = screen.getByRole("region", { name: "Request summary" });
    for (const label of ["Total requests", "Failed", "Pending", "Avg response", "Transferred"]) {
      expect(within(summary).getByText(label)).toBeInTheDocument();
    }
    expect(within(summary).getByText("10")).toBeInTheDocument();
    expect(within(summary).getByText("3")).toBeInTheDocument();
    expect(within(summary).getByText("1")).toBeInTheDocument();
    expect(within(summary).getByText("183 ms")).toBeInTheDocument();
    expect(within(summary).getByText("29.7 KB")).toBeInTheDocument();

    const inspector = screen.getByRole("complementary", { name: "Request detail" });
    expect(
      within(inspector).getAllByText("https://api.demo.invalid/v1/orders/preview").length,
    ).toBeGreaterThan(0);
    expect(within(inspector).getByText("HTTP 500")).toBeInTheDocument();
    expect(
      within(inspector).getByText("Upstream returned HTTP 500 (synthetic fixture)."),
    ).toBeInTheDocument();
    expect(within(inspector).getByRole("button", { name: "Copy URL" })).toBeEnabled();
    expect(within(inspector).getByRole("button", { name: "Copy cURL" })).toBeEnabled();
    expect(within(inspector).getByRole("button", { name: "Copy Response" })).toBeEnabled();
    expect(within(inspector).getByRole("button", { name: "Export" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Clear network requests" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Preserve captured requests" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Pause live view" })).toBeDisabled();
  });

  it("collapses and expands the summary strip", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    renderNetworkPage();

    await user.click(screen.getByRole("button", { name: "Collapse request summary" }));
    expect(screen.queryByText("Total requests")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand request summary" })).toBeInTheDocument();
    expect(screen.getByText(/10 requests · 3 failed · 1 pending/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Expand request summary" }));
    expect(screen.getByText("Total requests")).toBeInTheDocument();
  });

  it("filters by URL, method, status group and type", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    renderNetworkPage();

    const search = screen.getByRole("textbox", { name: "Filter demo requests" });
    expect(screen.getByRole("complementary", { name: "Request detail" })).toBeInTheDocument();
    await user.type(search, "orders");
    expect(dataRows()).toHaveLength(1);
    expect(screen.getByText("/v1/orders/preview")).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "Request detail" })).toBeInTheDocument();

    await user.clear(search);
    expect(dataRows()).toHaveLength(10);

    await user.click(screen.getByRole("combobox", { name: "Filter by method" }));
    await user.click(await screen.findByRole("option", { name: "POST" }));
    expect(dataRows()).toHaveLength(2);
    expect(screen.getByRole("complementary", { name: "Request detail" })).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Filter by method" }));
    await user.click(await screen.findByRole("option", { name: "All methods" }));
    await user.click(screen.getByRole("combobox", { name: "Filter by status" }));
    await user.click(await screen.findByRole("option", { name: "Failed" }));
    expect(dataRows()).toHaveLength(3);
    expect(screen.getByText("/v1/cart/items/42")).toBeInTheDocument();
    expect(screen.getByText("/v1/orders/preview")).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Filter by status" }));
    await user.click(await screen.findByRole("option", { name: "All statuses" }));
    await user.click(screen.getByRole("combobox", { name: "Filter by request type" }));
    await user.click(await screen.findByRole("option", { name: "XHR" }));
    expect(dataRows()).toHaveLength(1);
    expect(screen.getByText("/v1/profile/theme")).toBeInTheDocument();
    // The selected JSON request is hidden by the XHR filter, so the inspector closes.
    expect(screen.queryByRole("complementary", { name: "Request detail" })).not.toBeInTheDocument();

    await user.type(search, "does-not-exist");
    expect(screen.getByText("No requests match “does-not-exist”")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(dataRows()).toHaveLength(10);
    expect(search).toHaveValue("");
    expect(screen.queryByRole("complementary", { name: "Request detail" })).not.toBeInTheDocument();
  });

  it("switches inspector tabs and inspects pending, failed, redacted and unavailable states", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    renderNetworkPage();

    await user.click(screen.getByRole("tab", { name: "Headers" }));
    expect(screen.getByText("Request headers")).toBeInTheDocument();
    expect(screen.getByText("Response headers")).toBeInTheDocument();
    expect(screen.getAllByText("content-type").length).toBeGreaterThanOrEqual(2);
    await user.click(screen.getByText("/v1/session").closest("[data-request-id]")!);
    expect(
      screen.getAllByText(
        /Values marked \[redacted\] were captured while Show sensitive values was off/,
      ).length,
    ).toBeGreaterThan(0);
    await user.click(screen.getByText("/v1/orders/preview").closest("[data-request-id]")!);

    await user.click(screen.getByRole("tab", { name: "Payload" }));
    expect(screen.getByTestId("json-view")).toHaveTextContent('"paymentToken": "[redacted]"');
    expect(screen.getByText("Query parameters")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Response" }));
    expect(screen.getByTestId("json-view")).toHaveTextContent("DEMO_FIXTURE_FAILURE");
    await user.click(screen.getByRole("button", { name: "raw" }));
    expect(screen.getByText(/DEMO_FIXTURE_FAILURE/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "json" }));

    await user.click(screen.getByRole("tab", { name: "Timing" }));
    expect(
      screen.getByText(/Only total duration is available from fetch\/XMLHttpRequest/),
    ).toBeInTheDocument();
    expect(screen.getAllByText("412 ms").length).toBeGreaterThan(0);

    await user.click(screen.getByRole("tab", { name: "Overview" }));
    await user.click(screen.getByText("/v1/catalog?page=1").closest("[data-request-id]")!);
    let inspector = screen.getByRole("complementary", { name: "Request detail" });
    expect(within(inspector).getAllByText("24.0 KB").length).toBeGreaterThan(0);
    await user.click(within(inspector).getByRole("tab", { name: "Response" }));
    expect(within(inspector).getByText(/Fixture preview is trimmed/)).toBeInTheDocument();

    await user.click(screen.getByText("/v1/recommendations?limit=4").closest("[data-request-id]")!);
    inspector = screen.getByRole("complementary", { name: "Request detail" });
    expect(within(inspector).getAllByText("Pending").length).toBeGreaterThan(0);
    expect(within(inspector).getByRole("button", { name: "Copy Response" })).toBeDisabled();
    expect(within(inspector).getByText(/still pending in the demo fixture/)).toBeInTheDocument();

    await user.click(screen.getByText("/v1/cart/items/17").closest("[data-request-id]")!);
    inspector = screen.getByRole("complementary", { name: "Request detail" });
    expect(within(inspector).getAllByText("Failed").length).toBeGreaterThan(0);
    expect(
      within(inspector).getByText("Network request failed (synthetic timeout in demo fixture)."),
    ).toBeInTheDocument();
  });

  it("shows full payloads with copy and in-payload search highlighting", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    renderNetworkPage();

    await user.click(screen.getByRole("tab", { name: "Payload" }));
    expect(screen.getByText("Request body")).toBeInTheDocument();
    expect(screen.getByTestId("json-view")).toHaveTextContent('"cartId": "demo-cart-1"');

    const requestSearch = screen.getByRole("textbox", { name: "Search request payload" });
    await user.type(requestSearch, "cartId");
    expect(screen.getByText("1 match")).toBeInTheDocument();
    expect(screen.getByTestId("json-view").querySelector("mark")).toHaveTextContent("cartId");

    await user.clear(requestSearch);
    await user.type(requestSearch, "cart");
    expect(screen.getByText("2 matches")).toBeInTheDocument();
    const requestMarks = screen.getByTestId("json-view").querySelectorAll("mark");
    expect(requestMarks).toHaveLength(2);
    expect(requestMarks[0]).not.toHaveAttribute("data-active");
    await user.keyboard("{Enter}");
    expect(requestMarks[0]).toHaveAttribute("data-active", "true");
    expect(requestMarks[1]).not.toHaveAttribute("data-active");
    await user.keyboard("{Enter}");
    expect(requestMarks[1]).toHaveAttribute("data-active", "true");
    expect(requestMarks[0]).not.toHaveAttribute("data-active");
    await user.keyboard("{Shift>}{Enter}{/Shift}");
    expect(requestMarks[0]).toHaveAttribute("data-active", "true");

    await user.clear(requestSearch);
    await user.type(requestSearch, "not-present");
    expect(screen.getByText("No matches")).toBeInTheDocument();
    expect(screen.getByTestId("json-view")).toHaveTextContent('"cartId": "demo-cart-1"');

    await user.click(screen.getByRole("button", { name: "Copy request payload" }));
    expect(await navigator.clipboard.readText()).toContain('"paymentToken": "[redacted]"');
    expect(screen.getByText("Request payload copied")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Response" }));
    expect(screen.getByText("Response body")).toBeInTheDocument();
    const responseSearch = screen.getByRole("textbox", { name: "Search response payload" });
    await user.type(responseSearch, "DEMO_FIXTURE_FAILURE");
    expect(screen.getByText("1 match")).toBeInTheDocument();
    expect(screen.getByTestId("json-view").querySelector("mark")).toHaveTextContent(
      "DEMO_FIXTURE_FAILURE",
    );
    await user.click(screen.getByRole("button", { name: "Copy response payload" }));
    const copied = await navigator.clipboard.readText();
    expect(copied).toContain('"code": "DEMO_FIXTURE_FAILURE"');
    expect(copied).toContain("Synthetic upstream failure for inspector preview.");
    expect(screen.getByText("Response payload copied")).toBeInTheDocument();
  });

  it("copies the URL and sanitized cURL, sorts, resizes and toggles columns", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    renderNetworkPage();

    await user.click(screen.getByRole("button", { name: "Copy URL" }));
    expect(await navigator.clipboard.readText()).toBe("https://api.demo.invalid/v1/orders/preview");
    expect(screen.getByText("Request URL copied")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Copy cURL" }));
    const curl = await navigator.clipboard.readText();
    expect(curl).toContain("curl -X POST");
    expect(curl).toContain("https://api.demo.invalid/v1/orders/preview");
    expect(curl).toContain('"paymentToken":"[redacted]"');
    expect(curl).not.toContain("Bearer ");
    expect(curl).not.toContain("authorization");

    await user.click(screen.getByRole("button", { name: "Copy Response" }));
    const response = await navigator.clipboard.readText();
    expect(response).toContain('"code": "DEMO_FIXTURE_FAILURE"');
    expect(response).toContain('"message": "Synthetic upstream failure for inspector preview."');
    expect(screen.getByText("Response copied")).toBeInTheDocument();

    // Sort by duration toggles between descending and ascending.
    await user.click(screen.getByRole("button", { name: /Sort by Duration/ }));
    expect(screen.getByRole("columnheader", { name: /Duration/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    const firstAfterSort = dataRows()[0]?.getAttribute("data-request-id");
    expect(firstAfterSort).toBe("demo-req-009");
    await user.click(screen.getByRole("button", { name: /Sort by Duration/ }));
    expect(screen.getByRole("columnheader", { name: /Duration/ })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );

    // Column resizing via keyboard.
    const resizeHandle = screen.getByRole("separator", { name: "Resize Method column" });
    const before = Number(resizeHandle.getAttribute("aria-valuenow"));
    fireEvent.keyDown(resizeHandle, { key: "ArrowRight" });
    expect(Number(resizeHandle.getAttribute("aria-valuenow"))).toBe(before + 8);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      JSON.parse(window.localStorage.getItem(NETWORK_TABLE_STORAGE_KEY) ?? "{}"),
    ).toMatchObject({ widths: { method: before + 8 } });

    // Hide and restore a column.
    await user.click(screen.getByRole("button", { name: "Column visibility" }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Type" }));
    expect(screen.queryByRole("columnheader", { name: /Type/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Type" }));
    expect(screen.getByRole("columnheader", { name: /Type/ })).toBeInTheDocument();
  });

  it("docks the inspector bottom and closes it with Escape", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    renderNetworkPage();

    await user.click(screen.getByRole("button", { name: "Dock inspector to bottom" }));
    expect(screen.getByTestId("network-inspector").parentElement).toHaveClass("flex-col");
    expect(screen.getByRole("separator", { name: "Resize inspector" })).toHaveAttribute(
      "aria-orientation",
      "horizontal",
    );
    fireEvent.keyDown(screen.getByRole("separator", { name: "Resize inspector" }), {
      key: "ArrowUp",
    });

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("complementary", { name: "Request detail" })).not.toBeInTheDocument();
    await user.click(screen.getByText("/v1/orders/preview").closest("[data-request-id]")!);
    expect(screen.getByRole("complementary", { name: "Request detail" })).toBeInTheDocument();
  });
});
