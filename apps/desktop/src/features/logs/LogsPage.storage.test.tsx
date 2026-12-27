import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDesktopQueryClient } from "@/app/query-client";
import { useWorkspaceTargetStore } from "@/app/workspace-target-store";
import {
  resetActiveDeviceStoreForTests,
  useActiveDeviceStore,
} from "@/features/devices/active-device-store";
import { Toaster } from "@/app/Toaster";
import { useToastStore } from "@/app/toast-store";
import type * as ConnectionIpcModule from "@/features/connection/connection-ipc";
import {
  resetConnectionStoreForTests,
  seedConnectionForTests,
  useConnectionStore,
} from "@/features/connection/connection-store";
import type {
  LiveDevice,
  ServerStatus,
  StorageHealth,
} from "@/features/connection/connection-types";
import { LogsPage } from "@/features/logs/LogsPage";
import {
  resetLogsSelectionForTests,
  useLogsSelectionStore,
} from "@/features/logs/logs-selection-store";
import type {
  LogDetail,
  LogPage,
  LogQuery,
  LogRow,
  LogSessionSummary,
} from "@/features/logs/log-types";
import { seedHydratedPreferences } from "@/test/helpers";

const mocks = vi.hoisted(() => ({
  fetchLogSessions: vi.fn(),
  fetchLogPage: vi.fn(),
  fetchLogDetail: vi.fn(),
  clearSessionLogs: vi.fn(),
  exportSessionLogs: vi.fn(),
  fetchStorageHealth: vi.fn(),
}));

vi.mock("@/features/connection/connection-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof ConnectionIpcModule>();
  return {
    ...actual,
    isDesktopBackend: () => true,
  };
});

vi.mock("@/features/logs/logs-ipc", () => mocks);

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
    storage: { ok: true, error: null, droppedWrites: 0, writeBatches: 1, logEventsWritten: 3 },
    ...overrides,
  };
}

function makeDevice(overrides: Partial<LiveDevice> = {}): LiveDevice {
  return {
    sessionId: "sess_live",
    name: "Pixel 8",
    clientName: "@reactocrown/react-native",
    clientVersion: "0.1.0",
    platform: "android",
    deviceName: "Pixel 8",
    deviceId: "device-1",
    appName: "Orbit Tasks",
    appVersion: "1.0.0",
    osVersion: "15",
    runtimeVersion: null,
    capabilities: ["logs"],
    status: "connected",
    connectedAtMs: Date.now() - 5000,
    disconnectedAtMs: null,
    lastActivityAtMs: Date.now() - 1000,
    eventsReceived: 1,
    droppedReported: 0,
    ...overrides,
  };
}

function makeSession(overrides: Partial<LogSessionSummary> = {}): LogSessionSummary {
  return {
    sessionId: "sess_hist",
    appName: "Orbit Tasks",
    appVersion: "1.0.0",
    deviceName: "Pixel 8",
    platform: "android",
    osVersion: "15",
    clientName: "@reactocrown/react-native",
    clientVersion: "0.1.0",
    startedAtMs: 1_766_500_000_000,
    endedAtMs: 1_766_500_060_000,
    logCount: 3,
    networkCount: 0,
    droppedReported: 0,
    lastLogAtMs: 1_766_500_050_000,
    lastNetworkAtMs: null,
    ...overrides,
  };
}

function makeRow(id: number, overrides: Partial<LogRow> = {}): LogRow {
  return {
    id,
    eventId: `evt-${id}`,
    sessionId: "sess_hist",
    timestampMs: 1_766_500_000_000 + id * 1000,
    receivedAtMs: 1_766_500_000_050 + id * 1000,
    level: id === 1 ? "warning" : id === 3 ? "error" : "info",
    source: id === 2 ? "sync/engine" : "api/client",
    messagePreview: `Persisted message ${id}`,
    previewTruncated: false,
    repeatKey: `key-${id}`,
    argsPresent: true,
    stackPresent: id === 3,
    messageTruncated: false,
    argsTruncated: false,
    stackTruncated: false,
    ...overrides,
  };
}

function makePage(rows: LogRow[], overrides: Partial<LogPage> = {}): LogPage {
  const byLevel = { trace: 0, debug: 0, info: 0, warning: 0, error: 0 };
  for (const row of rows) {
    byLevel[row.level] += 1;
  }
  return {
    sessionId: "sess_hist",
    rows,
    hasOlder: false,
    hasNewer: false,
    matchedCount: rows.length,
    facets: {
      total: rows.length,
      byLevel,
      sources: Array.from(
        new Set(rows.map((row) => row.source).filter(Boolean) as string[]),
      ).sort(),
      droppedReported: 0,
    },
    ...overrides,
  };
}

function makeDetail(row: LogRow): LogDetail {
  return {
    id: row.id,
    eventId: row.eventId,
    sessionId: row.sessionId,
    timestampMs: row.timestampMs,
    receivedAtMs: row.receivedAtMs,
    level: row.level,
    source: row.source,
    message: `Full persisted message ${row.id} with complete detail`,
    messageTruncated: false,
    args: [{ orderId: "demo-order", safe: "visible" }],
    argsTruncated: false,
    stack: row.stackPresent ? "Error: Synthetic failure\n    at run (app.ts:1:1)" : null,
    stackTruncated: false,
    repeatKey: row.repeatKey,
  };
}

function renderLogsPage() {
  const queryClient = createDesktopQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <LogsPage />
      <Toaster />
    </QueryClientProvider>,
  );
}

function rowFor(text: string): HTMLElement {
  const row = screen.getByText(text).closest<HTMLElement>("[data-log-id]");
  if (!row) {
    throw new Error(`No row for ${text}`);
  }
  return row;
}

beforeEach(() => {
  vi.clearAllMocks();
  resetConnectionStoreForTests();
  resetActiveDeviceStoreForTests();
  resetLogsSelectionForTests();
  useWorkspaceTargetStore.setState({ logTarget: null, networkTarget: null });
  useToastStore.setState({ toasts: [] });
  seedHydratedPreferences({ workspace: "welcome" });
  const rows = [makeRow(1), makeRow(2), makeRow(3)];
  mocks.fetchLogSessions.mockResolvedValue([makeSession()]);
  mocks.fetchLogPage.mockResolvedValue(makePage(rows));
  mocks.fetchLogDetail.mockImplementation(async (_sessionId: string, eventId: string) => {
    const row = rows.find((item) => item.eventId === eventId);
    return row ? makeDetail(row) : null;
  });
  mocks.clearSessionLogs.mockResolvedValue({ sessionId: "sess_hist", cleared: 3 });
  mocks.exportSessionLogs.mockResolvedValue({
    sessionId: "sess_hist",
    path: "/tmp/reactocrown/exports/reactocrown-logs-sess_hist.json",
    logCount: 3,
    bytes: 2048,
    truncated: false,
    exportedAtMs: 1_766_500_100_000,
  });
  mocks.fetchStorageHealth.mockResolvedValue(null);
});

describe("LogsPage persisted storage", () => {
  it("loads the last stored session, filters, and lazily loads full detail", async () => {
    const user = userEvent.setup();
    seedConnectionForTests({ mode: "desktop", status: makeStatus() });
    renderLogsPage();

    expect(await screen.findByText("Persisted message 1")).toBeInTheDocument();
    expect(screen.getByText("History")).toBeInTheDocument();
    expect(screen.getByText(/3 stored logs · 1 error · 1 warning/)).toBeInTheDocument();
    expect(mocks.fetchLogSessions).toHaveBeenCalledWith(20);
    expect(mocks.fetchLogPage).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: "sess_hist",
        direction: "latest",
        level: null,
        source: null,
        search: null,
      }),
    );
    expect(mocks.fetchLogDetail).not.toHaveBeenCalled();

    const table = screen.getByTestId("logs-table");
    expect(
      within(table)
        .getAllByRole("row")
        .filter((row) => row.getAttribute("data-log-id") !== null),
    ).toHaveLength(3);
    expect(screen.getByRole("combobox", { name: "Select log session" })).toBeInTheDocument();

    await user.click(rowFor("Persisted message 3"));
    expect(
      await screen.findByText(/Full persisted message 3 with complete detail/),
    ).toBeInTheDocument();
    expect(mocks.fetchLogDetail).toHaveBeenCalledWith("sess_hist", "evt-3");
    const inspector = screen.getByRole("complementary", { name: "Log detail" });
    expect(within(inspector).getByText(/Error: Synthetic failure/)).toBeInTheDocument();
    expect(within(inspector).getByTestId("json-view")).toHaveTextContent("demo-order");

    await user.click(screen.getByRole("button", { name: /^Error/ }));
    await waitFor(() => {
      expect(mocks.fetchLogPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ level: "error" }),
      );
    });

    const search = screen.getByRole("textbox", { name: "Search logs" });
    await user.type(search, "checkout");
    await waitFor(() => {
      expect(mocks.fetchLogPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ level: "error", search: "checkout" }),
      );
    });
  });

  it("exports a sanitized file and clears only the selected session after confirmation", async () => {
    const user = userEvent.setup();
    const other = makeSession({
      sessionId: "sess_other",
      appName: "Ledger Lantern",
      logCount: 7,
      lastLogAtMs: 1_766_499_000_000,
    });
    mocks.fetchLogSessions.mockResolvedValue([makeSession(), other]);
    seedConnectionForTests({ mode: "desktop", status: makeStatus() });
    renderLogsPage();
    await screen.findByText("Persisted message 1");

    await user.click(screen.getByRole("button", { name: "Export logs" }));
    await waitFor(() => {
      expect(mocks.exportSessionLogs).toHaveBeenCalledWith("sess_hist");
    });
    expect(await screen.findByText("Logs exported")).toBeInTheDocument();
    expect(screen.getByText(/3 sanitized logs written to/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear logs" }));
    const dialog = await screen.findByRole("dialog", { name: "Clear logs for this session?" });
    expect(within(dialog).getByText(/permanently deletes 3 stored logs/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.clearSessionLogs).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Clear logs" }));
    const confirmDialog = await screen.findByRole("dialog", {
      name: "Clear logs for this session?",
    });
    mocks.fetchLogSessions.mockResolvedValue([
      makeSession({ logCount: 0, lastLogAtMs: null }),
      other,
    ]);
    mocks.fetchLogPage.mockResolvedValue(
      makePage([], {
        facets: {
          total: 0,
          byLevel: { trace: 0, debug: 0, info: 0, warning: 0, error: 0 },
          sources: [],
          droppedReported: 0,
        },
      }),
    );
    await user.click(within(confirmDialog).getByRole("button", { name: "Clear logs" }));
    await waitFor(() => {
      expect(mocks.clearSessionLogs).toHaveBeenCalledWith("sess_hist");
    });
    expect(mocks.clearSessionLogs).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Logs cleared")).toBeInTheDocument();
    expect(await screen.findByText("No logs stored for this session")).toBeInTheDocument();
    expect(mocks.fetchLogSessions).toHaveBeenCalled();
  });

  it("pauses the live view, catches up on resume, and shows unseen-log indicators", async () => {
    const user = userEvent.setup();
    const row1 = makeRow(1, {
      sessionId: "sess_live",
      eventId: "evt-live-1",
      messagePreview: "Live row 1",
    });
    const row2 = makeRow(2, {
      sessionId: "sess_live",
      eventId: "evt-live-2",
      messagePreview: "Live row 2",
    });
    const row3 = makeRow(3, {
      sessionId: "sess_live",
      eventId: "evt-live-3",
      messagePreview: "Live row 3",
    });
    const row4 = makeRow(4, {
      sessionId: "sess_live",
      eventId: "evt-live-4",
      messagePreview: "Live row 4",
    });
    const liveDevice = makeDevice();
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        devices: [liveDevice],
        connectedDevices: 1,
        totalEvents: 4,
        totalDropped: 2,
      }),
    });
    mocks.fetchLogSessions.mockResolvedValue([]);
    const newerByCursor = new Map<number, LogRow[]>([
      [1, [row2]],
      [2, [row3]],
      [3, [row4]],
    ]);
    mocks.fetchLogPage.mockImplementation(async (query: LogQuery) => {
      if (query.direction === "latest") {
        return makePage([row1], { sessionId: "sess_live" });
      }
      if (query.direction === "newer") {
        const rows = query.cursorId !== null ? (newerByCursor.get(query.cursorId) ?? []) : [];
        return makePage(rows, { sessionId: "sess_live" });
      }
      return makePage([], { sessionId: "sess_live" });
    });
    mocks.fetchLogDetail.mockImplementation(async (_sessionId: string, eventId: string) =>
      makeDetail({ ...row1, eventId }),
    );

    renderLogsPage();
    expect(await screen.findByText("Live row 1")).toBeInTheDocument();
    expect(screen.getByText("Live")).toBeInTheDocument();
    expect(
      screen.getByText(/2 events reported dropped by SDK queues on the server/),
    ).toBeInTheDocument();

    // Simulate a live update arriving from the Tauri channel.
    act(() => {
      useConnectionStore.setState((state) => ({
        liveLogRevision: state.liveLogRevision + 1,
      }));
    });
    expect(await screen.findByText("Live row 2")).toBeInTheDocument();

    // Turning auto-scroll off records new logs in the unseen indicator.
    await user.click(screen.getByRole("switch", { name: "Auto-scroll" }));
    act(() => {
      useConnectionStore.setState((state) => ({
        liveLogRevision: state.liveLogRevision + 1,
      }));
    });
    expect(await screen.findByText("Live row 3")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "1 new log" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "1 new log" }));
    expect(screen.queryByRole("button", { name: "1 new log" })).not.toBeInTheDocument();

    // Pause freezes the view while capture continues in local storage.
    await user.click(screen.getByRole("button", { name: "Pause live view" }));
    expect(screen.getAllByText("Paused").length).toBeGreaterThan(0);
    expect(
      screen.getByText(/Live view paused\. Capture continues in local storage/),
    ).toBeInTheDocument();
    act(() => {
      useConnectionStore.setState((state) => ({
        liveLogRevision: state.liveLogRevision + 1,
      }));
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(screen.queryByText("Live row 4")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Resume live view" }));
    expect(await screen.findByText("Live row 4")).toBeInTheDocument();
    expect(screen.queryByText(/Live view paused/)).not.toBeInTheDocument();

    await user.click(rowFor("Live row 1"));
    expect(await screen.findByText(/Full persisted message 1/)).toBeInTheDocument();
  });

  it("shows stored log count rather than all received device events for a live session", async () => {
    const liveDevice = makeDevice({ eventsReceived: 23 });
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        devices: [liveDevice],
        connectedDevices: 1,
        totalEvents: 23,
      }),
    });
    mocks.fetchLogSessions.mockResolvedValue([
      makeSession({ sessionId: "sess_live", logCount: 1 }),
    ]);
    mocks.fetchLogPage.mockResolvedValue(
      makePage([makeRow(1, { sessionId: "sess_live" })], { sessionId: "sess_live" }),
    );
    renderLogsPage();
    expect(await screen.findByText("Persisted message 1")).toBeInTheDocument();
    await waitFor(() => {
      expect(useLogsSelectionStore.getState().context?.logCount).toBe(1);
    });
  });

  it("shows connected-empty, storage-error and no-session states honestly", async () => {
    const storageError: StorageHealth = {
      ok: false,
      error: "Local log storage queue is full; new logs were not saved.",
      droppedWrites: 4,
      writeBatches: 1,
      logEventsWritten: 0,
    };
    const liveDevice = makeDevice();
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        devices: [liveDevice],
        connectedDevices: 1,
        storage: storageError,
      }),
    });
    mocks.fetchLogSessions.mockResolvedValue([]);
    mocks.fetchLogPage.mockResolvedValue(
      makePage([], {
        sessionId: "sess_live",
        facets: {
          total: 0,
          byLevel: { trace: 0, debug: 0, info: 0, warning: 0, error: 0 },
          sources: [],
          droppedReported: 0,
        },
      }),
    );
    const { unmount } = renderLogsPage();
    expect(await screen.findByText("No events captured yet")).toBeInTheDocument();
    expect((await screen.findAllByText(/Local log storage queue is full/)).length).toBeGreaterThan(
      0,
    );
    unmount();

    resetConnectionStoreForTests();
    useToastStore.setState({ toasts: [] });
    seedConnectionForTests({ mode: "desktop", status: makeStatus() });
    mocks.fetchLogSessions.mockResolvedValue([]);
    renderLogsPage();
    expect(await screen.findByText("No logs captured yet")).toBeInTheDocument();
    expect(screen.getByText("No session selected")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Open demo fixture" }));
    expect(await screen.findByText("Demo fixture")).toBeInTheDocument();
  });
  it("opens a targeted Logs error from Overview and resets on active device switch", async () => {
    const histA = makeSession({ sessionId: "sess_a", identityKey: "dev-a", logCount: 3 });
    const histB = makeSession({
      sessionId: "sess_b",
      identityKey: "dev-b",
      appName: "Other App",
      logCount: 1,
    });
    seedConnectionForTests({ mode: "desktop", status: makeStatus() });
    const rowB = makeRow(22, {
      sessionId: "sess_b",
      eventId: "evt-b-1",
      messagePreview: "Target B row",
    });
    mocks.fetchLogSessions.mockResolvedValue([histA, histB]);
    mocks.fetchLogPage.mockImplementation(async (query: LogQuery) => {
      if (query.sessionId === "sess_b") {
        return makePage([rowB], { sessionId: "sess_b" });
      }
      return makePage([makeRow(1, { sessionId: "sess_a" })], { sessionId: "sess_a" });
    });
    mocks.fetchLogDetail.mockImplementation(async (sessionId: string, eventId: string) => {
      if (sessionId === "sess_b" && eventId === "evt-b-1") {
        return makeDetail(rowB);
      }
      return null;
    });
    useWorkspaceTargetStore.getState().openLog({ sessionId: "sess_b", eventId: "evt-b-1" });
    renderLogsPage();

    expect(await screen.findByText("Target B row")).toBeInTheDocument();
    expect(await screen.findByText(/Full persisted message 22/)).toBeInTheDocument();
    expect(mocks.fetchLogDetail).toHaveBeenCalledWith("sess_b", "evt-b-1");
    expect(useWorkspaceTargetStore.getState().logTarget).toBeNull();

    act(() => {
      useActiveDeviceStore.getState().selectDevice({
        identityKey: "dev-a",
        sessionId: "sess_a",
      });
    });
    expect(await screen.findByText("Persisted message 1")).toBeInTheDocument();
    expect(screen.queryByText("Target B row")).not.toBeInTheDocument();
  });
});
