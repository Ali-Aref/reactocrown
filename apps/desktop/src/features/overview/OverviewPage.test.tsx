import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDesktopQueryClient } from "@/app/query-client";
import { useRouteStore } from "@/app/router";
import { useToastStore } from "@/app/toast-store";
import { useWorkspaceTargetStore } from "@/app/workspace-target-store";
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
import type { LogRow, LogSessionSummary } from "@/features/logs/log-types";
import type { NetworkRow } from "@/features/network/network-types";
import { OverviewPage } from "@/features/overview/OverviewPage";
import type { SessionOverview } from "@/features/overview/overview-types";
import { seedHydratedPreferences } from "@/test/helpers";

const mocks = vi.hoisted(() => ({
  desktop: true,
  fetchLogSessions: vi.fn(),
  fetchSessionOverview: vi.fn(),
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

vi.mock("@/features/overview/overview-ipc", () => ({
  fetchSessionOverview: mocks.fetchSessionOverview,
}));

function makeDevice(overrides: Partial<LiveDevice> = {}): LiveDevice {
  return {
    sessionId: "sess_a",
    identityKey: "device-a",
    localAlias: null,
    name: "Pixel A",
    clientName: "@reactocrown/react-native",
    clientVersion: "0.1.0",
    platform: "android",
    deviceName: "Pixel A",
    deviceId: "device-a",
    appName: "App A",
    appVersion: "1.0.0",
    osVersion: "15",
    runtimeVersion: "0.81.0",
    capabilities: ["logs", "network"],
    status: "connected",
    connectedAtMs: Date.now() - 10_000,
    disconnectedAtMs: null,
    lastActivityAtMs: Date.now() - 1000,
    eventsReceived: 1,
    droppedReported: 0,
    ...overrides,
  };
}

function makeStatus(overrides: Partial<ServerStatus> = {}): ServerStatus {
  return {
    state: "running",
    port: 9090,
    address: "ws://127.0.0.1:9090",
    protocolVersion: 1,
    serverVersion: "0.1.0",
    startedAtMs: Date.now() - 60_000,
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
    storage: null,
    ...overrides,
  };
}

function makeSession(overrides: Partial<LogSessionSummary> = {}): LogSessionSummary {
  return {
    sessionId: "sess_a",
    identityKey: "device-a",
    deviceAlias: null,
    appName: "App A",
    appVersion: "1.0.0",
    deviceName: "Pixel A",
    platform: "android",
    osVersion: "15",
    clientName: "@reactocrown/react-native",
    clientVersion: "0.1.0",
    startedAtMs: 1_766_500_000_000,
    endedAtMs: 1_766_500_060_000,
    logCount: 3,
    networkCount: 2,
    droppedReported: 0,
    lastLogAtMs: 1_766_500_055_000,
    lastNetworkAtMs: 1_766_500_058_000,
    capabilities: ["logs", "network"],
    deviceId: "device-a",
    runtimeVersion: "0.81.0",
    ...overrides,
  };
}

function makeLogRow(overrides: Partial<LogRow> = {}): LogRow {
  return {
    id: 1,
    eventId: "evt-1",
    sessionId: "sess_a",
    timestampMs: 1_766_500_030_000,
    receivedAtMs: 1_766_500_030_100,
    level: "error",
    source: "checkout/api",
    messagePreview: "Synthetic checkout failure",
    previewTruncated: false,
    repeatKey: "error|checkout/api|Synthetic checkout failure",
    argsPresent: true,
    stackPresent: true,
    messageTruncated: false,
    argsTruncated: false,
    stackTruncated: false,
    ...overrides,
  };
}

function makeNetworkRow(overrides: Partial<NetworkRow> = {}): NetworkRow {
  return {
    id: 1,
    sessionId: "sess_a",
    requestId: "req-1",
    transport: "fetch",
    method: "POST",
    url: "http://127.0.0.1:7070/v1/error",
    state: "failed",
    statusCode: 503,
    statusText: "Service Unavailable",
    durationMs: 412,
    startedAtMs: 1_766_500_040_000,
    completedAtMs: 1_766_500_040_412,
    requestSizeBytes: 48,
    responseSizeBytes: 120,
    errorMessage: "Synthetic upstream failure",
    hasRequestBody: true,
    hasResponseBody: false,
    requestBodyTruncated: false,
    responseBodyTruncated: false,
    requestBodyOmitted: null,
    responseBodyOmitted: null,
    hasTiming: false,
    ...overrides,
  };
}

function makeOverview(overrides: Partial<SessionOverview> = {}): SessionOverview {
  return {
    session: makeSession(),
    generatedAtMs: Date.now(),
    logTotal: 3,
    logLevels: { trace: 0, debug: 0, info: 1, warning: 1, error: 1 },
    networkTotal: 2,
    networkFailed: 1,
    networkPending: 0,
    networkCancelled: 0,
    networkInterrupted: 0,
    networkAverageDurationMs: 206,
    networkTransferredBytes: 2048,
    statusCounts: {
      success: 1,
      redirect: 0,
      clientError: 0,
      serverError: 1,
      failed: 0,
      pending: 0,
      cancelled: 0,
      interrupted: 0,
      unknown: 0,
    },
    recentErrors: [makeLogRow()],
    recentFailedRequests: [makeNetworkRow()],
    activity: Array.from({ length: 30 }, (_, index) => ({
      startMs: 1_766_500_000_000 + index * 60_000,
      endMs: 1_766_500_060_000 + index * 60_000,
      logs: index === 29 ? 3 : 0,
      logErrors: index === 29 ? 1 : 0,
      network: index === 29 ? 2 : 0,
    })),
    ...overrides,
  };
}

function renderOverview() {
  const queryClient = createDesktopQueryClient();
  const result = render(
    <QueryClientProvider client={queryClient}>
      <OverviewPage />
    </QueryClientProvider>,
  );
  return { ...result, queryClient };
}

describe("OverviewPage", () => {
  beforeEach(() => {
    mocks.desktop = true;
    vi.clearAllMocks();
    useToastStore.setState({ toasts: [] });
    resetConnectionStoreForTests();
    resetActiveDeviceStoreForTests();
    useWorkspaceTargetStore.setState({ logTarget: null, networkTarget: null });
    useRouteStore.setState({ route: "overview" });
    seedHydratedPreferences({ workspace: "welcome" });
    mocks.fetchLogSessions.mockResolvedValue([]);
  });

  it("renders clearly labeled demo metrics, charts and recent lists from fixtures", async () => {
    const user = userEvent.setup();
    mocks.desktop = false;
    renderOverview();

    expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
    expect(screen.getByText("Demo fixture")).toBeInTheDocument();
    expect(screen.getAllByText(/Ledger Lantern \(Demo\)/).length).toBeGreaterThan(0);
    const metrics = screen.getByRole("region", { name: "Session metrics" });
    expect(
      within(within(metrics).getByRole("group", { name: "Total logs" })).getByText("14"),
    ).toBeInTheDocument();
    expect(
      within(within(metrics).getByRole("group", { name: "Errors & warnings" })).getByText("4"),
    ).toBeInTheDocument();
    expect(
      within(within(metrics).getByRole("group", { name: "Network requests" })).getByText("10"),
    ).toBeInTheDocument();
    expect(
      within(within(metrics).getByRole("group", { name: "Failed requests" })).getByText("3"),
    ).toBeInTheDocument();
    expect(
      within(within(metrics).getByRole("group", { name: "Avg request duration" })).getByText(
        "183 ms",
      ),
    ).toBeInTheDocument();
    expect(
      within(within(metrics).getByRole("group", { name: "Connected devices" })).getByText(
        "Not connected",
      ),
    ).toBeInTheDocument();

    expect(screen.getByRole("heading", { name: "Application information" })).toBeInTheDocument();
    expect(screen.getAllByText("Not reported").length).toBeGreaterThan(0);
    expect(screen.getByRole("img", { name: /Request activity graph/ })).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: /Error and warning distribution: 2 errors, 2 warnings/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /HTTP status distribution/ })).toBeInTheDocument();
    expect(screen.getByText("Reported capabilities")).toBeInTheDocument();
    expect(screen.getAllByText("state").length).toBeGreaterThan(0);
    expect(screen.getAllByText("not reported").length).toBeGreaterThan(0);

    const errorButtons = screen.getAllByRole("button", { name: /^Open error log:/ });
    expect(errorButtons).toHaveLength(2);
    await user.click(errorButtons[0]!);
    expect(useRouteStore.getState().route).toBe("logs");
    expect(useWorkspaceTargetStore.getState().logTarget).toEqual({
      sessionId: "demo-fixture",
      eventId: "demo-log-014",
    });

    const failedButtons = screen.getAllByRole("button", { name: /^Open failed request:/ });
    expect(failedButtons).toHaveLength(3);
    await user.click(failedButtons[0]!);
    expect(useRouteStore.getState().route).toBe("network-requests");
    expect(useWorkspaceTargetStore.getState().networkTarget).toMatchObject({
      sessionId: "demo-fixture",
    });
  });

  it("loads real live overview aggregates and opens recent rows in their own inspectors", async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const overview = makeOverview();
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        devices: [device],
        connectedDevices: 1,
        totalEvents: 3,
      }),
    });
    mocks.fetchSessionOverview.mockResolvedValue(overview);
    renderOverview();

    expect(await screen.findByText("Synthetic checkout failure")).toBeInTheDocument();
    expect(mocks.fetchSessionOverview).toHaveBeenCalledWith("sess_a");
    expect(screen.getAllByText("Live").length).toBeGreaterThan(0);
    const metrics = screen.getByRole("region", { name: "Session metrics" });
    expect(
      within(within(metrics).getByRole("group", { name: "Connected devices" })).getByText("1"),
    ).toBeInTheDocument();
    expect(
      within(within(metrics).getByRole("group", { name: "Avg request duration" })).getByText(
        "206 ms",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("0.81.0")).toBeInTheDocument();
    expect(screen.getByText(/\/v1\/error/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Open error log:/ }));
    expect(useRouteStore.getState().route).toBe("logs");
    expect(useWorkspaceTargetStore.getState().logTarget).toEqual({
      sessionId: "sess_a",
      eventId: "evt-1",
    });

    await user.click(screen.getByRole("button", { name: /^Open failed request:/ }));
    expect(useRouteStore.getState().route).toBe("network-requests");
    expect(useWorkspaceTargetStore.getState().networkTarget).toEqual({
      sessionId: "sess_a",
      requestId: "req-1",
    });
  });

  it("isolates devices during rapid switches and discards stale overview responses", async () => {
    const deviceA = makeDevice({
      sessionId: "sess_a",
      identityKey: "device-a",
      name: "Pixel A",
      deviceId: "device-a",
      appName: "App A",
    });
    const deviceB = makeDevice({
      sessionId: "sess_b",
      identityKey: "device-b",
      name: "Pixel B",
      deviceId: "device-b",
      appName: "App B",
      connectedAtMs: Date.now() - 5000,
    });
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        devices: [deviceA, deviceB],
        connectedDevices: 2,
      }),
    });
    useActiveDeviceStore.getState().selectDevice({ identityKey: "device-a", sessionId: "sess_a" });

    let resolveA!: (value: SessionOverview) => void;
    const deferredA = new Promise<SessionOverview>((resolve) => {
      resolveA = resolve;
    });
    const overviewA = makeOverview({
      session: makeSession({ sessionId: "sess_a", appName: "App A" }),
      logTotal: 999,
      recentErrors: [],
      recentFailedRequests: [],
    });
    const overviewB = makeOverview({
      session: makeSession({
        sessionId: "sess_b",
        identityKey: "device-b",
        appName: "App B",
        deviceName: "Pixel B",
      }),
      logTotal: 77,
      recentErrors: [
        makeLogRow({
          sessionId: "sess_b",
          eventId: "evt-b",
          messagePreview: "Only device B error",
        }),
      ],
      recentFailedRequests: [],
    });
    mocks.fetchSessionOverview.mockImplementation((sessionId: string) =>
      sessionId === "sess_a" ? deferredA : Promise.resolve(overviewB),
    );

    const { queryClient } = renderOverview();
    await waitFor(() => {
      expect(mocks.fetchSessionOverview).toHaveBeenCalledWith("sess_a");
    });
    expect(screen.getByText("Loading session overview from local storage…")).toBeInTheDocument();

    act(() => {
      useActiveDeviceStore
        .getState()
        .selectDevice({ identityKey: "device-b", sessionId: "sess_b" });
    });

    expect(await screen.findByText("Only device B error")).toBeInTheDocument();
    const metrics = screen.getByRole("region", { name: "Session metrics" });
    expect(
      within(within(metrics).getByRole("group", { name: "Total logs" })).getByText("77"),
    ).toBeInTheDocument();

    await act(async () => {
      resolveA(overviewA);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.queryByText("999")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Only device B error")).toBeInTheDocument();
    expect(queryClient.getQueryData(["overview", "sess_a"])).toBeUndefined();
    expect(mocks.fetchSessionOverview).toHaveBeenCalledWith("sess_b");
  });

  it("shows an honest empty state on desktop when no session is selected", async () => {
    renderOverview();
    expect(await screen.findByText("No debugging session selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Connection setup/ })).toBeInTheDocument();
  });
});
