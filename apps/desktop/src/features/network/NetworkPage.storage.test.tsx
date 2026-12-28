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
import { NetworkPage } from "@/features/network/NetworkPage";
import type {
  NetworkDetail,
  NetworkPage as NetworkPageData,
  NetworkQuery,
  NetworkRow,
} from "@/features/network/network-types";
import type { LogSessionSummary } from "@/features/logs/log-types";
import { seedHydratedPreferences } from "@/test/helpers";

const mocks = vi.hoisted(() => ({
  fetchLogSessions: vi.fn(),
  fetchNetworkPage: vi.fn(),
  fetchNetworkRows: vi.fn(),
  fetchNetworkDetail: vi.fn(),
  clearSessionNetwork: vi.fn(),
  exportSessionNetwork: vi.fn(),
  exportNetworkRequest: vi.fn(),
  setNetworkPreservation: vi.fn(),
}));

vi.mock("@/features/connection/connection-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof ConnectionIpcModule>();
  return {
    ...actual,
    isDesktopBackend: () => true,
  };
});

vi.mock("@/features/network/network-ipc", () => ({
  fetchNetworkPage: mocks.fetchNetworkPage,
  fetchNetworkRows: mocks.fetchNetworkRows,
  fetchNetworkDetail: mocks.fetchNetworkDetail,
  clearSessionNetwork: mocks.clearSessionNetwork,
  exportSessionNetwork: mocks.exportSessionNetwork,
  exportNetworkRequest: mocks.exportNetworkRequest,
  setNetworkPreservation: mocks.setNetworkPreservation,
}));

vi.mock("@/features/logs/logs-ipc", () => ({
  fetchLogSessions: mocks.fetchLogSessions,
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
      networkRequestsWritten: 3,
    },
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
    appName: "ReactoCrown Playground",
    appVersion: "0.1.0",
    osVersion: "15",
    runtimeVersion: null,
    capabilities: ["logs", "network"],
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
    sessionId: "sess_hist",
    appName: "ReactoCrown Playground",
    appVersion: "0.1.0",
    deviceName: "Pixel 8",
    platform: "android",
    osVersion: "15",
    clientName: "@reactocrown/react-native",
    clientVersion: "0.1.0",
    startedAtMs: 1_766_500_000_000,
    endedAtMs: 1_766_500_060_000,
    logCount: 2,
    networkCount: 3,
    droppedReported: 0,
    lastLogAtMs: 1_766_500_050_000,
    lastNetworkAtMs: 1_766_500_050_000,
    ...overrides,
  };
}

function makeRow(id: number, overrides: Partial<NetworkRow> = {}): NetworkRow {
  return {
    id,
    sessionId: "sess_hist",
    requestId: `req-${id}`,
    transport: id === 2 ? "xhr" : "fetch",
    method: id === 2 ? "POST" : "GET",
    url: `http://127.0.0.1:7070/v1/tasks/${id}?token=demo-query-token`,
    state: id === 3 ? "failed" : "success",
    statusCode: id === 3 ? null : id === 2 ? 201 : 200,
    statusText: id === 3 ? null : "OK",
    durationMs: id === 3 ? null : 100 + id * 10,
    startedAtMs: 1_766_500_000_000 + id * 1000,
    completedAtMs: id === 3 ? null : 1_766_500_000_000 + id * 1000 + 100 + id * 10,
    requestSizeBytes: id === 2 ? 48 : 0,
    responseSizeBytes: id === 3 ? null : 512,
    errorMessage: id === 3 ? "Request timed out" : null,
    hasRequestBody: id === 2,
    hasResponseBody: id !== 3,
    requestBodyTruncated: false,
    responseBodyTruncated: false,
    requestBodyOmitted: null,
    responseBodyOmitted: id === 3 ? "empty" : null,
    hasTiming: false,
    ...overrides,
  };
}

function makePage(rows: NetworkRow[], overrides: Partial<NetworkPageData> = {}): NetworkPageData {
  let failed = 0;
  let pending = 0;
  let durationTotal = 0;
  let durationCount = 0;
  let transferred = 0;
  for (const row of rows) {
    if (row.state === "failed" || (row.statusCode !== null && row.statusCode >= 400)) {
      failed += 1;
    }
    if (row.state === "pending" || row.state === "open") {
      pending += 1;
    }
    if (row.durationMs !== null) {
      durationTotal += row.durationMs;
      durationCount += 1;
    }
    transferred += row.responseSizeBytes ?? 0;
  }
  return {
    sessionId: rows[0]?.sessionId ?? "sess_hist",
    rows,
    hasMore: false,
    matchedCount: rows.length,
    facets: {
      total: rows.length,
      failed,
      pending,
      cancelled: 0,
      averageDurationMs: durationCount > 0 ? Math.round(durationTotal / durationCount) : null,
      transferredBytes: transferred,
      droppedReported: 0,
    },
    ...overrides,
  };
}

function makeDetail(row: NetworkRow): NetworkDetail {
  return {
    ...row,
    requestHeaders: {
      authorization: "Bearer demo-auth-token",
      accept: "application/json",
    },
    responseHeaders: {
      "content-type": "application/json",
      "set-cookie": "demo_session=fixture-cookie",
    },
    requestBody: row.hasRequestBody
      ? { value: { title: "Synthetic task", password: "demo-password-2026" }, bytes: 48 }
      : null,
    responseBody: row.hasResponseBody
      ? { value: { ok: true, token: "demo-response-token" }, bytes: 512 }
      : null,
    timing: null,
  };
}

function renderNetworkPage() {
  const queryClient = createDesktopQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <NetworkPage />
      <Toaster />
    </QueryClientProvider>,
  );
}

function rowsInTable(): HTMLElement[] {
  return Array.from(
    screen.getByTestId("network-table").querySelectorAll<HTMLElement>("[data-request-id]"),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  resetConnectionStoreForTests();
  resetActiveDeviceStoreForTests();
  useWorkspaceTargetStore.setState({ logTarget: null, networkTarget: null });
  useToastStore.setState({ toasts: [] });
  window.localStorage.clear();
  seedHydratedPreferences({ workspace: "welcome" });
  const rows = [makeRow(1), makeRow(2), makeRow(3)];
  mocks.fetchLogSessions.mockResolvedValue([makeSession()]);
  mocks.fetchNetworkPage.mockResolvedValue(makePage(rows));
  mocks.fetchNetworkRows.mockResolvedValue([]);
  mocks.fetchNetworkDetail.mockImplementation(async (_sessionId: string, requestId: string) => {
    const row = rows.find((item) => item.requestId === requestId);
    return row ? makeDetail(row) : null;
  });
  mocks.clearSessionNetwork.mockResolvedValue({ sessionId: "sess_hist", cleared: 3 });
  mocks.exportSessionNetwork.mockResolvedValue({
    sessionId: "sess_hist",
    path: "/tmp/reactocrown/exports/reactocrown-network-sess_hist.json",
    requestCount: 3,
    bytes: 2048,
    truncated: false,
    exportedAtMs: 1_766_500_100_000,
  });
  mocks.exportNetworkRequest.mockResolvedValue({
    sessionId: "sess_hist",
    path: "/tmp/reactocrown/exports/reactocrown-network-request-sess_hist-req-2.json",
    requestCount: 1,
    bytes: 1024,
    truncated: false,
    exportedAtMs: 1_766_500_100_000,
  });
  mocks.setNetworkPreservation.mockImplementation(async (enabled: boolean) => enabled);
});

describe("NetworkPage persisted capture", () => {
  it("loads stored requests, lazily loads detail, copies cURL, exports and clears", async () => {
    const user = userEvent.setup();
    seedConnectionForTests({ mode: "desktop", status: makeStatus() });
    renderNetworkPage();

    expect(await screen.findByText("/v1/tasks/1?token=demo-query-token")).toBeInTheDocument();
    expect(rowsInTable()).toHaveLength(3);
    expect(screen.getByText("History")).toBeInTheDocument();
    expect(screen.getByText(/Showing 3 of 3 requests · 3 total · 1 failed/)).toBeInTheDocument();
    expect(mocks.fetchNetworkPage).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: "sess_hist",
        direction: "latest",
        cursorId: null,
        search: null,
        method: null,
        statusGroup: null,
        transport: null,
        sortBy: "time",
        sortDir: "asc",
      }),
    );
    expect(mocks.fetchNetworkDetail).not.toHaveBeenCalled();

    await user.click(
      screen.getByText("/v1/tasks/2?token=demo-query-token").closest("[data-request-id]")!,
    );
    expect(mocks.fetchNetworkDetail).toHaveBeenCalledWith("sess_hist", "req-2");

    const inspector = screen.getByRole("complementary", { name: "Request detail" });
    await waitFor(() => {
      expect(within(inspector).queryByText(/Loading request details/)).not.toBeInTheDocument();
    });
    await user.click(within(inspector).getByRole("tab", { name: "Headers" }));
    expect(within(inspector).getAllByText("Bearer demo-auth-token").length).toBeGreaterThan(0);
    expect(within(inspector).getAllByText("demo_session=fixture-cookie").length).toBeGreaterThan(0);

    await user.click(within(inspector).getByRole("button", { name: "Copy cURL" }));
    const curl = await navigator.clipboard.readText();
    expect(curl).toContain("curl -X POST");
    expect(curl).toContain("http://127.0.0.1:7070/v1/tasks/2?token=demo-query-token");
    expect(curl).toContain("authorization: Bearer demo-auth-token");
    expect(curl).not.toContain("set-cookie");

    await waitFor(() => {
      expect(within(inspector).getByRole("button", { name: "Export" })).toBeEnabled();
    });
    await user.click(within(inspector).getByRole("button", { name: "Export" }));
    await waitFor(() => {
      expect(mocks.exportNetworkRequest).toHaveBeenCalledWith("sess_hist", "req-2");
    });
    expect(await screen.findByText("Request exported")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Export network requests" }));
    await waitFor(() => {
      expect(mocks.exportSessionNetwork).toHaveBeenCalledWith("sess_hist");
    });
    expect(await screen.findByText("Requests exported")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear network requests" }));
    let dialog = await screen.findByRole("dialog", { name: "Clear requests for this session?" });
    expect(within(dialog).getByText(/permanently deletes 3 stored requests/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.clearSessionNetwork).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Clear network requests" }));
    dialog = await screen.findByRole("dialog", { name: "Clear requests for this session?" });
    mocks.fetchLogSessions.mockResolvedValue([makeSession({ networkCount: 0, logCount: 2 })]);
    mocks.fetchNetworkPage.mockResolvedValue(makePage([], { sessionId: "sess_hist" }));
    await user.click(within(dialog).getByRole("button", { name: "Clear requests" }));
    await waitFor(() => {
      expect(mocks.clearSessionNetwork).toHaveBeenCalledWith("sess_hist");
    });
    expect(await screen.findByText("Requests cleared")).toBeInTheDocument();
    expect(await screen.findByText("No requests stored for this session")).toBeInTheDocument();
  });

  it("applies search, method, status and type filters and server-side sorting", async () => {
    const user = userEvent.setup();
    seedConnectionForTests({ mode: "desktop", status: makeStatus() });
    renderNetworkPage();
    await screen.findByText("/v1/tasks/1?token=demo-query-token");

    const search = screen.getByRole("textbox", { name: "Filter network requests" });
    await user.type(search, "tasks");
    await waitFor(() => {
      expect(mocks.fetchNetworkPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "tasks" }),
      );
    });

    await user.click(screen.getByRole("combobox", { name: "Filter by method" }));
    await user.click(await screen.findByRole("option", { name: "POST" }));
    await waitFor(() => {
      expect(mocks.fetchNetworkPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "tasks", method: "POST" }),
      );
    });

    await user.click(screen.getByRole("combobox", { name: "Filter by status" }));
    await user.click(await screen.findByRole("option", { name: "Failed" }));
    await waitFor(() => {
      expect(mocks.fetchNetworkPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ method: "POST", statusGroup: "failed" }),
      );
    });

    await user.click(screen.getByRole("combobox", { name: "Filter by request type" }));
    await user.click(await screen.findByRole("option", { name: "XHR" }));
    await waitFor(() => {
      expect(mocks.fetchNetworkPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ statusGroup: "failed", transport: "xhr" }),
      );
    });

    await user.click(screen.getByRole("button", { name: "Sort by Duration" }));
    await waitFor(() => {
      expect(mocks.fetchNetworkPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ sortBy: "duration", sortDir: "desc" }),
      );
    });
  });

  it("pauses and resumes the live view, follows newer pages, and toggles preservation", async () => {
    const user = userEvent.setup();
    const liveDevice = makeDevice();
    const row1 = makeRow(1, { sessionId: "sess_live", requestId: "req-live-1" });
    const row2 = makeRow(2, {
      sessionId: "sess_live",
      requestId: "req-live-2",
      url: "http://127.0.0.1:7070/v1/tasks/live-2",
    });
    const row3 = makeRow(3, {
      sessionId: "sess_live",
      requestId: "req-live-3",
      url: "http://127.0.0.1:7070/v1/tasks/live-3",
    });
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        devices: [liveDevice],
        connectedDevices: 1,
        totalEvents: 4,
        totalDropped: 2,
      }),
    });
    mocks.fetchLogSessions.mockResolvedValue([
      makeSession({
        sessionId: "sess_live",
        networkCount: 3,
        endedAtMs: null,
        lastNetworkAtMs: Date.now(),
      }),
    ]);
    mocks.fetchNetworkPage.mockImplementation(async (query: NetworkQuery) => {
      if (query.direction === "newer") {
        if (query.cursorId === row1.id) {
          return makePage([row2], { sessionId: "sess_live" });
        }
        if (query.cursorId === row2.id) {
          return makePage([row3], { sessionId: "sess_live" });
        }
        return makePage([], { sessionId: "sess_live" });
      }
      return makePage([row1], { sessionId: "sess_live" });
    });
    mocks.fetchNetworkDetail.mockImplementation(async (_sessionId: string, requestId: string) =>
      makeDetail([row1, row2, row3].find((row) => row.requestId === requestId) ?? row1),
    );

    renderNetworkPage();
    expect(await screen.findByText("/v1/tasks/1?token=demo-query-token")).toBeInTheDocument();
    expect(screen.getByText("Live")).toBeInTheDocument();
    expect(
      screen.getByText(/2 events reported dropped by SDK queues on the server/),
    ).toBeInTheDocument();

    act(() => {
      useConnectionStore.setState((state) => ({
        liveNetworkRevision: state.liveNetworkRevision + 1,
      }));
    });
    await waitFor(() => {
      expect(mocks.fetchNetworkPage).toHaveBeenCalledWith(
        expect.objectContaining({ direction: "newer", cursorId: row1.id }),
      );
    });
    expect(await screen.findByText("/v1/tasks/live-2")).toBeInTheDocument();

    // Pause freezes the live view; capture revisions are ignored until resume.
    await user.click(screen.getByRole("button", { name: "Pause live view" }));
    expect(screen.getAllByText("Paused").length).toBeGreaterThan(0);
    expect(
      screen.getByText(/Live view paused\. Capture continues in local storage/),
    ).toBeInTheDocument();
    const callsBeforePause = mocks.fetchNetworkPage.mock.calls.length;
    act(() => {
      useConnectionStore.setState((state) => ({
        liveNetworkRevision: state.liveNetworkRevision + 1,
      }));
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(mocks.fetchNetworkPage.mock.calls.length).toBe(callsBeforePause);
    expect(screen.queryByText("/v1/tasks/live-3")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Resume live view" }));
    expect(await screen.findByText("/v1/tasks/live-3")).toBeInTheDocument();
    expect(mocks.fetchNetworkPage).toHaveBeenCalledWith(
      expect.objectContaining({ direction: "newer", cursorId: row2.id }),
    );

    const preserve = screen.getByRole("switch", { name: "Preserve captured requests" });
    expect(preserve).toBeChecked();
    await user.click(preserve);
    await waitFor(() => {
      expect(mocks.setNetworkPreservation).toHaveBeenCalledWith(false);
    });
    expect(screen.getByRole("switch", { name: "Preserve captured requests" })).not.toBeChecked();
    await user.click(screen.getByRole("switch", { name: "Preserve captured requests" }));
    await waitFor(() => {
      expect(mocks.setNetworkPreservation).toHaveBeenCalledWith(true);
    });
  });

  it("updates a pending live row when it completes while the live view is open", async () => {
    const user = userEvent.setup();
    const liveDevice = makeDevice();
    const startedAt = Date.now() - 2000;
    const pendingRow = makeRow(1, {
      sessionId: "sess_live",
      requestId: "req-live-pending",
      url: "http://127.0.0.1:7070/v1/slow",
      state: "pending",
      statusCode: null,
      statusText: null,
      durationMs: null,
      startedAtMs: startedAt,
      completedAtMs: null,
      responseSizeBytes: null,
      errorMessage: null,
      hasResponseBody: false,
      responseBodyOmitted: null,
    });
    const completedRow: NetworkRow = {
      ...pendingRow,
      state: "success",
      statusCode: 200,
      statusText: "OK",
      durationMs: 420,
      completedAtMs: startedAt + 420,
      responseSizeBytes: 256,
      hasResponseBody: true,
    };
    let completed = false;
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({ devices: [liveDevice], connectedDevices: 1, totalEvents: 2 }),
    });
    mocks.fetchLogSessions.mockResolvedValue([
      makeSession({
        sessionId: "sess_live",
        networkCount: 1,
        endedAtMs: null,
        lastNetworkAtMs: Date.now(),
      }),
    ]);
    // Newer-page queries only return rows beyond the loaded cursor; the pending
    // row's completion updates the existing row in place.
    mocks.fetchNetworkPage.mockImplementation(async (query: NetworkQuery) => {
      if (query.direction === "newer") {
        const page = makePage([completed ? completedRow : pendingRow], {
          sessionId: "sess_live",
        });
        return { ...page, rows: [], hasMore: false, matchedCount: 1 };
      }
      return makePage([pendingRow], { sessionId: "sess_live" });
    });
    mocks.fetchNetworkRows.mockImplementation(async (_sessionId: string, requestIds: string[]) =>
      requestIds.includes("req-live-pending") ? [completedRow] : [],
    );
    mocks.fetchNetworkDetail.mockImplementation(async () =>
      makeDetail(completed ? completedRow : pendingRow),
    );

    renderNetworkPage();
    expect(await screen.findByText("/v1/slow")).toBeInTheDocument();
    expect(screen.getByText(/1 pending/)).toBeInTheDocument();

    await user.click(screen.getByText("/v1/slow").closest("[data-request-id]")!);
    const inspector = screen.getByRole("complementary", { name: "Request detail" });
    expect((await within(inspector).findAllByText("Still pending")).length).toBeGreaterThan(0);

    completed = true;
    act(() => {
      useConnectionStore.setState((state) => ({
        liveNetworkRevision: state.liveNetworkRevision + 1,
      }));
    });

    await waitFor(() => {
      expect(mocks.fetchNetworkRows).toHaveBeenCalledWith("sess_live", ["req-live-pending"]);
    });
    await waitFor(() => {
      expect(within(inspector).queryByText("Still pending")).not.toBeInTheDocument();
    });
    expect(screen.getByText(/0 pending/)).toBeInTheDocument();
    expect(within(rowsInTable()[0]!).getByText("200")).toBeInTheDocument();
  });

  it("shows WebSocket connections with lifecycle states, filters, detail and live updates", async () => {
    const user = userEvent.setup();
    const liveDevice = makeDevice();
    const startedAt = Date.now() - 1500;
    const openRow = makeRow(10, {
      sessionId: "sess_live",
      requestId: "ws-live-1",
      transport: "websocket",
      method: null,
      url: "ws://127.0.0.1:7070/v1/ws",
      state: "open",
      statusCode: null,
      statusText: null,
      durationMs: null,
      startedAtMs: startedAt,
      completedAtMs: null,
      requestSizeBytes: null,
      responseSizeBytes: null,
      hasRequestBody: false,
      hasResponseBody: false,
      openedAtMs: startedAt + 40,
      closeCode: null,
    });
    const closedRow: NetworkRow = {
      ...openRow,
      state: "success",
      durationMs: 320,
      completedAtMs: startedAt + 320,
      closeCode: 1000,
    };
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        devices: [liveDevice],
        connectedDevices: 1,
        totalEvents: 2,
      }),
    });
    mocks.fetchLogSessions.mockResolvedValue([
      makeSession({
        sessionId: "sess_live",
        networkCount: 0,
        websocketCount: 1,
        endedAtMs: null,
        lastNetworkAtMs: Date.now(),
      }),
    ]);
    let closed = false;
    mocks.fetchNetworkPage.mockImplementation(async (query: NetworkQuery) => {
      if (query.direction === "newer") {
        return { ...makePage([], { sessionId: "sess_live" }), rows: [] };
      }
      if (query.transport === "websocket") {
        return makePage([closed ? closedRow : openRow], { sessionId: "sess_live" });
      }
      return makePage([closed ? closedRow : openRow], { sessionId: "sess_live" });
    });
    mocks.fetchNetworkRows.mockImplementation(async () => (closed ? [closedRow] : [openRow]));
    mocks.fetchNetworkDetail.mockImplementation(async () => ({
      ...makeDetail(closed ? closedRow : openRow),
      requestHeaders: null,
      responseHeaders: null,
      requestBody: null,
      responseBody: null,
    }));

    renderNetworkPage();
    expect(await screen.findByText("/v1/ws")).toBeInTheDocument();
    expect(screen.getByText("Open")).toBeInTheDocument();
    expect(screen.getByText("WebSocket")).toBeInTheDocument();
    expect(screen.getByText(/Showing 1 of 1 request/)).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Filter by request type" }));
    await user.click(await screen.findByRole("option", { name: "WebSocket" }));
    await waitFor(() => {
      expect(mocks.fetchNetworkPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ transport: "websocket" }),
      );
    });

    await user.click(screen.getByText("/v1/ws").closest("[data-request-id]")!);
    const inspector = screen.getByRole("complementary", { name: "Request detail" });
    await waitFor(() => {
      expect(within(inspector).queryByText(/Loading request details/)).not.toBeInTheDocument();
    });
    expect(within(inspector).getAllByText("Connection URL").length).toBeGreaterThan(0);
    expect(within(inspector).getAllByText("Time to open").length).toBeGreaterThan(0);
    expect(within(inspector).getByText("40 ms")).toBeInTheDocument();
    expect(within(inspector).queryByRole("tab", { name: "Headers" })).not.toBeInTheDocument();
    expect(within(inspector).queryByRole("tab", { name: "Payload" })).not.toBeInTheDocument();
    expect(within(inspector).queryByRole("tab", { name: "Response" })).not.toBeInTheDocument();
    expect(within(inspector).getByRole("tab", { name: "Overview" })).toBeInTheDocument();
    expect(within(inspector).getByRole("tab", { name: "Timing" })).toBeInTheDocument();
    expect(within(inspector).queryByRole("button", { name: "Copy cURL" })).not.toBeInTheDocument();
    expect(
      within(inspector).queryByRole("button", { name: "Copy Response" }),
    ).not.toBeInTheDocument();
    expect(within(inspector).getByRole("button", { name: "Copy URL" })).toBeEnabled();
    expect(within(inspector).getByRole("button", { name: "Export" })).toBeEnabled();

    closed = true;
    act(() => {
      useConnectionStore.setState((state) => ({
        liveNetworkRevision: state.liveNetworkRevision + 1,
      }));
    });
    await waitFor(() => {
      expect(mocks.fetchNetworkRows).toHaveBeenCalledWith("sess_live", ["ws-live-1"]);
    });
    await waitFor(() => {
      expect(within(inspector).getAllByText("Closed").length).toBeGreaterThan(0);
    });
    expect(within(inspector).getByText("1000")).toBeInTheDocument();
  });

  it("shows honest empty, connected-empty and storage error states", async () => {
    const storageError: StorageHealth = {
      ok: false,
      error: "Local storage queue is full; new events were not saved.",
      droppedWrites: 2,
      writeBatches: 1,
      logEventsWritten: 0,
      networkRequestsWritten: 0,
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
    mocks.fetchLogSessions.mockResolvedValue([
      makeSession({ sessionId: "sess_live", networkCount: 0, endedAtMs: null }),
    ]);
    mocks.fetchNetworkPage.mockResolvedValue(makePage([], { sessionId: "sess_live" }));
    const { unmount } = renderNetworkPage();
    expect(await screen.findByText("No requests captured yet")).toBeInTheDocument();
    expect((await screen.findAllByText(/Local storage queue is full/)).length).toBeGreaterThan(0);
    unmount();

    resetConnectionStoreForTests();
    useToastStore.setState({ toasts: [] });
    seedConnectionForTests({ mode: "desktop", status: makeStatus() });
    mocks.fetchLogSessions.mockResolvedValue([]);
    renderNetworkPage();
    expect(await screen.findByText("No requests captured yet")).toBeInTheDocument();
    expect(screen.getByText("No session selected")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Open demo fixture" }));
    expect(await screen.findByText("Demo fixture")).toBeInTheDocument();
  });
  it("opens a targeted Network request from Overview and resets on active device switch", async () => {
    const histA = makeSession({ sessionId: "sess_a", identityKey: "dev-a", networkCount: 3 });
    const histB = makeSession({
      sessionId: "sess_b",
      identityKey: "dev-b",
      appName: "Other App",
      networkCount: 1,
    });
    seedConnectionForTests({ mode: "desktop", status: makeStatus() });
    const rowB = makeRow(22, {
      sessionId: "sess_b",
      requestId: "req-target",
      url: "http://127.0.0.1:7070/v1/target-b",
    });
    mocks.fetchLogSessions.mockResolvedValue([histA, histB]);
    mocks.fetchNetworkPage.mockImplementation(async (query: NetworkQuery) => {
      if (query.sessionId === "sess_b") {
        return makePage([rowB], { sessionId: "sess_b" });
      }
      return makePage([makeRow(1, { sessionId: "sess_a" })], { sessionId: "sess_a" });
    });
    mocks.fetchNetworkDetail.mockImplementation(async (sessionId: string, requestId: string) => {
      if (sessionId === "sess_b" && requestId === "req-target") {
        return makeDetail(rowB);
      }
      return null;
    });
    useWorkspaceTargetStore.getState().openNetwork({
      sessionId: "sess_b",
      requestId: "req-target",
    });
    renderNetworkPage();

    expect(await screen.findByText("/v1/target-b")).toBeInTheDocument();
    await waitFor(() => {
      expect(mocks.fetchNetworkDetail).toHaveBeenCalledWith("sess_b", "req-target");
    });
    expect(useWorkspaceTargetStore.getState().networkTarget).toBeNull();

    act(() => {
      useActiveDeviceStore.getState().selectDevice({
        identityKey: "dev-a",
        sessionId: "sess_a",
      });
    });
    expect(await screen.findByText("/v1/tasks/1?token=demo-query-token")).toBeInTheDocument();
    expect(screen.queryByText("/v1/target-b")).not.toBeInTheDocument();
  });
});
