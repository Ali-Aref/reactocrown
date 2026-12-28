import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePreferencesStore } from "@/app/preferences-store";
import { createDesktopQueryClient } from "@/app/query-client";
import type * as ConnectionIpcModule from "@/features/connection/connection-ipc";
import {
  resetConnectionStoreForTests,
  seedConnectionForTests,
} from "@/features/connection/connection-store";
import type { LiveDevice, ServerStatus } from "@/features/connection/connection-types";
import {
  resetActiveDeviceStoreForTests,
  useActiveDeviceStore,
} from "@/features/devices/active-device-store";
import type { LogSessionSummary } from "@/features/logs/log-types";
import { StatePage } from "@/features/state/StatePage";
import type { StateStoreDetail, StateStoreSummary } from "@/features/state/state-types";
import { seedHydratedPreferences } from "@/test/helpers";

const mocks = vi.hoisted(() => ({
  desktop: true,
  fetchLogSessions: vi.fn(),
  fetchStateStores: vi.fn(),
  fetchStateStoreDetail: vi.fn(),
  requestStateResync: vi.fn(),
  editStateValue: vi.fn(),
}));

vi.mock("@/features/connection/connection-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof ConnectionIpcModule>();
  return {
    ...actual,
    isDesktopBackend: () => mocks.desktop,
  };
});

vi.mock("@/features/logs/logs-ipc", () => ({
  fetchLogSessions: mocks.fetchLogSessions,
}));

vi.mock("@/features/state/state-ipc", () => ({
  fetchStateStores: mocks.fetchStateStores,
  fetchStateStoreDetail: mocks.fetchStateStoreDetail,
  requestStateResync: mocks.requestStateResync,
  editStateValue: mocks.editStateValue,
}));

function makeStatus(overrides: Partial<ServerStatus> = {}): ServerStatus {
  return {
    state: "running",
    port: 9090,
    address: "ws://127.0.0.1:9090",
    protocolVersion: 1,
    serverVersion: "0.1.0",
    startedAtMs: Date.now() - 10_000,
    error: null,
    suggestedPort: null,
    pairing: { token: "rc_test_token", expiresAtMs: Date.now() + 1_800_000 },
    devices: [],
    connectedDevices: 0,
    totalEvents: 0,
    totalDropped: 0,
    handshakeAttempts: 0,
    handshakeFailures: 0,
    lastFailure: null,
    connecting: null,
    lastEventAtMs: null,
    storage: {
      ok: true,
      error: null,
      droppedWrites: 0,
      writeBatches: 1,
      logEventsWritten: 3,
      networkRequestsWritten: 0,
    },
    ...overrides,
  };
}

function makeDevice(overrides: Partial<LiveDevice> = {}): LiveDevice {
  return {
    sessionId: "sess_live",
    identityKey: "device-1",
    localAlias: null,
    name: "Pixel 8",
    clientName: "@reactocrown/react-native",
    clientVersion: "0.1.0",
    platform: "android",
    deviceName: "Pixel 8",
    deviceId: "device-1",
    appName: "ReactoCrown Playground",
    appVersion: "0.1.0",
    osVersion: "15",
    runtimeVersion: "0.81.0",
    capabilities: ["logs", "network", "state"],
    status: "connected",
    connectedAtMs: Date.now() - 5000,
    disconnectedAtMs: null,
    lastActivityAtMs: Date.now() - 1000,
    eventsReceived: 4,
    droppedReported: 0,
    ...overrides,
  };
}

function makeSession(overrides: Partial<LogSessionSummary> = {}): LogSessionSummary {
  return {
    sessionId: "sess_live",
    identityKey: "device-1",
    deviceAlias: null,
    appName: "ReactoCrown Playground",
    appVersion: "0.1.0",
    deviceName: "Pixel 8",
    platform: "android",
    osVersion: "15",
    clientName: "@reactocrown/react-native",
    clientVersion: "0.1.0",
    capabilities: ["logs", "network", "state"],
    startedAtMs: 1_766_500_000_000,
    endedAtMs: null,
    logCount: 2,
    networkCount: 0,
    droppedReported: 0,
    lastLogAtMs: 1_766_500_050_000,
    lastNetworkAtMs: null,
    ...overrides,
  };
}

function makeStoreDetail(overrides: Partial<StateStoreDetail> = {}): StateStoreDetail {
  return {
    sessionId: "sess_live",
    storeId: "profile-store",
    name: "Profile Store",
    revision: 2,
    editable: true,
    allowedPaths: ["profile.displayName"],
    updateCount: 2,
    snapshotBytes: 128,
    snapshotTruncated: false,
    resyncRequired: false,
    updatedAtMs: 1_766_500_050_000,
    changeCount: 1,
    snapshot: {
      profile: {
        displayName: "Playground Developer",
        role: "developer",
        preferences: { theme: "dark", density: "comfortable" },
      },
      flags: { experimentalSync: false },
      apiToken: "demo-state-token-42",
    },
    changes: [
      {
        revision: 2,
        path: "profile.displayName",
        kind: "set",
        previous: "Playground Developer 0",
        current: "Playground Developer",
        timestampMs: 1_766_500_050_000,
        receivedAtMs: 1_766_500_050_005,
      },
    ],
    ...overrides,
  };
}

function summaryFromDetail(detail: StateStoreDetail): StateStoreSummary {
  const { snapshot: _snapshot, changes: _changes, ...summary } = detail;
  return summary;
}

function renderStatePage() {
  const queryClient = createDesktopQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <StatePage />
    </QueryClientProvider>,
  );
}

function seedLiveDesktop(
  options: {
    capabilities?: LiveDevice["capabilities"];
    detail?: StateStoreDetail;
    storedSessions?: LogSessionSummary[];
  } = {},
) {
  const capabilities = options.capabilities ?? ["logs", "network", "state"];
  const device = makeDevice({ capabilities });
  seedConnectionForTests({
    mode: "desktop",
    status: makeStatus({
      devices: [device],
      connectedDevices: 1,
      totalEvents: 4,
    }),
  });
  const detail = options.detail ?? makeStoreDetail();
  mocks.fetchLogSessions.mockResolvedValue(options.storedSessions ?? [makeSession()]);
  mocks.fetchStateStores.mockResolvedValue([summaryFromDetail(detail)]);
  mocks.fetchStateStoreDetail.mockResolvedValue(detail);
  mocks.requestStateResync.mockResolvedValue(undefined);
  mocks.editStateValue.mockResolvedValue({
    requestId: "edit-1",
    storeId: detail.storeId,
    path: "profile.displayName",
    ok: true,
    revision: detail.revision + 1,
  });
  return { detail, device };
}

beforeEach(() => {
  mocks.desktop = true;
  mocks.fetchLogSessions.mockReset();
  mocks.fetchStateStores.mockReset();
  mocks.fetchStateStoreDetail.mockReset();
  mocks.requestStateResync.mockReset();
  mocks.editStateValue.mockReset();
  resetConnectionStoreForTests();
  resetActiveDeviceStoreForTests();
  seedHydratedPreferences();
});

describe("StatePage", () => {
  it("renders the clearly labeled fictional demo fixture read-only with search and diffs", async () => {
    mocks.desktop = false;
    const user = userEvent.setup();
    renderStatePage();

    expect(await screen.findByText("Demo fixture")).toBeInTheDocument();
    expect(screen.getAllByText("Checkout Store").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Profile Store").length).toBeGreaterThan(0);
    expect(screen.getByText(/fictional Zustand stores · read-only/)).toBeInTheDocument();
    expect(mocks.fetchStateStores).not.toHaveBeenCalled();

    const tree = screen.getByRole("tree", { name: "State tree" });
    expect(tree).toBeInTheDocument();

    // Expand nested checkout and inspect a changed value with previous/current diff.
    await user.click(screen.getByRole("button", { name: "Expand checkout" }));
    await user.click(screen.getByRole("button", { name: "Inspect state path checkout.step" }));
    expect(await screen.findByText("Selected path")).toBeInTheDocument();
    expect(screen.getByText(/Demo fixture is fictional and read-only/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit value" })).not.toBeInTheDocument();
    expect(screen.getAllByText("checkout.step").length).toBeGreaterThan(0);
    expect(screen.getByText("Previous value & diff")).toBeInTheDocument();
    expect(screen.getByText(/replaced · r4/)).toBeInTheDocument();

    // Property search auto-expands matching nested values.
    await user.type(screen.getByLabelText("Search state properties"), "subtotal");
    expect(document.querySelector('[data-state-path="cart.subtotal"]')).not.toBeNull();
    expect(document.querySelector('[data-state-path="checkout.step"]')).toBeNull();

    await user.clear(screen.getByLabelText("Search state properties"));
    await user.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(document.querySelector('[data-state-path="cart.subtotal"]')).toBeNull();
    await user.click(screen.getByRole("button", { name: "Expand all" }));
    expect(document.querySelector('[data-state-path="cart.subtotal"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: "Refresh state inspector" })).toBeDisabled();
  });

  it("docks the state inspector to the bottom while keeping stores and tree visible", async () => {
    mocks.desktop = false;
    const user = userEvent.setup();
    renderStatePage();

    await screen.findByRole("complementary", { name: "State detail" });
    await user.click(screen.getByRole("button", { name: "Dock inspector to bottom" }));
    expect(usePreferencesStore.getState().preferences.inspectorPosition).toBe("bottom");

    const inspector = screen.getByTestId("state-inspector");
    expect(inspector.parentElement).toHaveClass("flex-col");
    expect(
      screen.getByRole("complementary", { name: "Registered state stores" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tree", { name: "State tree" })).toBeInTheDocument();

    const separator = screen.getByRole("separator", { name: "Resize inspector" });
    expect(separator).toHaveAttribute("aria-orientation", "horizontal");
    fireEvent.keyDown(separator, { key: "ArrowUp" });
    expect(usePreferencesStore.getState().preferences.inspectorHeight).toBe(316);
  });

  it("shows live snapshots, applies an allowlisted edit after confirmation and refreshes", async () => {
    seedLiveDesktop();
    const user = userEvent.setup();
    renderStatePage();

    expect(await screen.findByText("Profile Store")).toBeInTheDocument();
    expect(await screen.findByText("Live")).toBeInTheDocument();
    expect(screen.getByText("Edits enabled")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Expand profile" }));
    await user.click(
      await screen.findByRole("button", { name: "Inspect state path profile.displayName" }),
    );
    expect(JSON.stringify(mocks.editStateValue.mock.calls)).toBe("[]");
    const editButton = await screen.findByRole("button", { name: "Edit value" });
    await user.click(editButton);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Confirm state edit")).toBeInTheDocument();
    const input = within(dialog).getByLabelText("New state value");
    await user.clear(input);
    await user.type(input, "Edited Name");
    await user.click(within(dialog).getByRole("button", { name: "Confirm edit" }));

    await waitFor(() => {
      expect(mocks.editStateValue).toHaveBeenCalledWith(
        "sess_live",
        "profile-store",
        "profile.displayName",
        "Edited Name",
        2,
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("rejects invalid typed input locally and surfaces rejected adapter edits", async () => {
    const detail = makeStoreDetail({
      storeId: "cart-store",
      name: "Cart Store",
      editable: true,
      allowedPaths: ["sequence"],
      snapshot: { sequence: 0, checkout: { step: "cart" } },
      changes: [],
    });
    seedLiveDesktop({ detail });
    mocks.editStateValue.mockResolvedValue({
      requestId: "edit-rejected",
      storeId: "cart-store",
      path: "sequence",
      ok: false,
      error: "The connected adapter rejected this value.",
    });
    const user = userEvent.setup();
    renderStatePage();
    await screen.findByText("Cart Store");
    await user.click(await screen.findByRole("button", { name: "Inspect state path sequence" }));
    await user.click(await screen.findByRole("button", { name: "Edit value" }));

    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByLabelText("New state value");
    await user.clear(input);
    await user.type(input, "not-a-number");
    await user.click(within(dialog).getByRole("button", { name: "Confirm edit" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("finite number");
    expect(document.querySelector('[role="dialog"] [role="alert"]')).toHaveTextContent(
      "finite number",
    );
    expect(mocks.editStateValue).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, "7");
    await user.click(within(dialog).getByRole("button", { name: "Confirm edit" }));
    await waitFor(() => {
      expect(mocks.editStateValue).toHaveBeenCalledWith(
        "sess_live",
        "cart-store",
        "sequence",
        7,
        2,
      );
    });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "The connected adapter rejected this value.",
    );
  });

  it("renders historical sessions read-only and refreshes without remote resync", async () => {
    const historical = makeSession({
      sessionId: "sess_hist",
      identityKey: "device-old",
      endedAtMs: 1_766_500_060_000,
      deviceName: "Old Pixel",
    });
    const detail = makeStoreDetail({ sessionId: "sess_hist" });
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        devices: [
          makeDevice({
            sessionId: "sess_hist",
            identityKey: "device-old",
            deviceId: "device-old",
            deviceName: "Old Pixel",
            name: "Old Pixel",
            capabilities: ["logs", "state"],
            status: "disconnected",
            disconnectedAtMs: 1_766_500_060_000,
          }),
        ],
        connectedDevices: 0,
      }),
    });
    useActiveDeviceStore.setState({
      selection: { identityKey: "device-old", sessionId: "sess_hist" },
    });
    mocks.fetchLogSessions.mockResolvedValue([historical]);
    mocks.fetchStateStores.mockResolvedValue([summaryFromDetail(detail)]);
    mocks.fetchStateStoreDetail.mockResolvedValue(detail);
    const user = userEvent.setup();
    renderStatePage();

    expect(await screen.findByText("History")).toBeInTheDocument();
    await screen.findByText("Profile Store");
    await user.click(await screen.findByRole("button", { name: "Expand profile" }));
    await user.click(
      await screen.findByRole("button", { name: "Inspect state path profile.displayName" }),
    );
    expect(
      await screen.findByText("Historical sessions are read-only. State edits are unavailable."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit value" })).not.toBeInTheDocument();

    const storesCalls = mocks.fetchStateStores.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Refresh state inspector" }));
    await waitFor(() => {
      expect(mocks.fetchStateStores.mock.calls.length).toBeGreaterThan(storesCalls);
    });
    expect(mocks.requestStateResync).not.toHaveBeenCalled();
  });

  it("shows unsupported capability and auto-requests resync on revision gaps once", async () => {
    seedLiveDesktop({ capabilities: ["logs", "network"] });
    const first = renderStatePage();
    expect(await screen.findByText("State inspection not enabled")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh state inspector" })).toBeDisabled();
    expect(mocks.fetchStateStores).not.toHaveBeenCalled();
    first.unmount();

    resetConnectionStoreForTests();
    resetActiveDeviceStoreForTests();
    mocks.fetchStateStores.mockReset();
    mocks.fetchStateStoreDetail.mockReset();
    mocks.requestStateResync.mockReset();
    const resyncDetail = makeStoreDetail({ resyncRequired: true, revision: 4 });
    seedLiveDesktop({ detail: resyncDetail, capabilities: ["logs", "network", "state"] });
    renderStatePage();
    expect(await screen.findByText("Resync needed")).toBeInTheDocument();
    await waitFor(() => {
      expect(mocks.requestStateResync).toHaveBeenCalledWith("sess_live", "profile-store");
    });
    expect(mocks.requestStateResync).toHaveBeenCalledTimes(1);
    expect((await screen.findAllByText(/revision gap was detected/i)).length).toBeGreaterThan(0);
  });

  it("shows storage errors with retry and manual resync failures visibly", async () => {
    seedLiveDesktop();
    mocks.fetchStateStores.mockRejectedValue(new Error("sqlite busy"));
    const user = userEvent.setup();
    renderStatePage();
    expect(
      await screen.findByText("State storage unavailable", {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/sqlite busy/)).toBeInTheDocument();
    const detail = makeStoreDetail();
    mocks.fetchStateStores.mockResolvedValue([summaryFromDetail(detail)]);
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect((await screen.findAllByText("Profile Store")).length).toBeGreaterThan(0);

    mocks.requestStateResync.mockRejectedValueOnce(
      new Error("The selected device is not connected."),
    );
    await user.click(screen.getByRole("button", { name: "Refresh state inspector" }));
    expect(await screen.findByText(/The selected device is not connected\./)).toBeInTheDocument();
  });
});
