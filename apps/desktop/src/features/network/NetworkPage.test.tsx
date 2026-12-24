import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Toaster } from "@/app/Toaster";
import { NetworkPage } from "@/features/network/NetworkPage";
import { seedHydratedPreferences } from "@/test/helpers";

function renderNetworkPage() {
  return render(
    <>
      <NetworkPage />
      <Toaster />
    </>,
  );
}

function dataRows(): HTMLElement[] {
  const table = screen.getByTestId("network-table");
  return within(table)
    .getAllByRole("row")
    .filter((row) => row.querySelector("td") !== null);
}

describe("NetworkPage demo shell", () => {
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
    expect(within(inspector).getByRole("button", { name: "Copy cURL" })).toBeDisabled();
    expect(within(inspector).getByRole("button", { name: "Export" })).toBeDisabled();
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
    expect(screen.getByRole("complementary", { name: "Request detail" })).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Filter by status" }));
    await user.click(await screen.findByRole("option", { name: "All statuses" }));
    await user.click(screen.getByRole("combobox", { name: "Filter by request type" }));
    await user.click(await screen.findByRole("option", { name: "XHR" }));
    expect(dataRows()).toHaveLength(1);
    expect(screen.getByText("/v1/profile/theme")).toBeInTheDocument();
    // The selected JSON request is hidden by the XHR filter, so the inspector closes.
    expect(screen.queryByRole("complementary", { name: "Request detail" })).not.toBeInTheDocument();

    await user.type(search, "does-not-exist");
    expect(screen.getByText("No demo requests match these filters")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(dataRows()).toHaveLength(10);
    expect(search).toHaveValue("");
    expect(screen.queryByRole("complementary", { name: "Request detail" })).not.toBeInTheDocument();
  });

  it("switches inspector tabs and inspects pending, failed, redacted and oversized states", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    renderNetworkPage();

    await user.click(screen.getByRole("tab", { name: "Headers" }));
    expect(screen.getByText("Request headers")).toBeInTheDocument();
    expect(screen.getByText("Response headers")).toBeInTheDocument();
    expect(screen.getAllByText("content-type").length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByRole("tab", { name: "Payload" }));
    expect(screen.getByTestId("json-view")).toHaveTextContent('"paymentToken": "[redacted]"');

    await user.click(screen.getByRole("tab", { name: "Response" }));
    expect(screen.getByTestId("json-view")).toHaveTextContent("DEMO_FIXTURE_FAILURE");

    await user.click(screen.getByRole("tab", { name: "Timing" }));
    expect(
      screen.getByText(/Only total duration is available for this fixture/),
    ).toBeInTheDocument();
    expect(screen.getAllByText("412 ms").length).toBeGreaterThan(0);

    await user.click(screen.getByRole("tab", { name: "Overview" }));
    await user.click(screen.getByText("/v1/catalog?page=1").closest("tr")!);
    let inspector = screen.getByRole("complementary", { name: "Request detail" });
    expect(within(inspector).getAllByText("24.0 KB").length).toBeGreaterThan(0);
    await user.click(within(inspector).getByRole("tab", { name: "Response" }));
    expect(within(inspector).getByText(/Fixture preview is trimmed/)).toBeInTheDocument();

    await user.click(screen.getByText("/v1/recommendations?limit=4").closest("tr")!);
    inspector = screen.getByRole("complementary", { name: "Request detail" });
    expect(within(inspector).getByText("Pending")).toBeInTheDocument();
    expect(within(inspector).getByText(/still pending in the demo fixture/)).toBeInTheDocument();

    await user.click(screen.getByText("/v1/cart/items/17").closest("tr")!);
    inspector = screen.getByRole("complementary", { name: "Request detail" });
    expect(within(inspector).getByText("Failed")).toBeInTheDocument();
    expect(
      within(inspector).getByText("Network request failed (synthetic timeout in demo fixture)."),
    ).toBeInTheDocument();
  });

  it("copies the URL, docks bottom and closes the inspector with Escape", async () => {
    const user = userEvent.setup();
    seedHydratedPreferences({ workspace: "demo" });
    renderNetworkPage();

    await user.click(screen.getByRole("button", { name: "Copy URL" }));
    expect(await navigator.clipboard.readText()).toBe("https://api.demo.invalid/v1/orders/preview");
    expect(screen.getByText("Request URL copied")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Dock inspector to bottom" }));
    expect(screen.getByRole("separator", { name: "Resize inspector" })).toHaveAttribute(
      "aria-orientation",
      "horizontal",
    );
    fireEvent.keyDown(screen.getByRole("separator", { name: "Resize inspector" }), {
      key: "ArrowUp",
    });

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("complementary", { name: "Request detail" })).not.toBeInTheDocument();
    await user.click(screen.getByText("/v1/orders/preview").closest("tr")!);
    expect(screen.getByRole("complementary", { name: "Request detail" })).toBeInTheDocument();
  });
});
