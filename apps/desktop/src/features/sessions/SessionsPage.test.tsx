import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDesktopQueryClient } from "@/app/query-client";
import { useRouteStore } from "@/app/router";
import { Toaster } from "@/app/Toaster";
import { useToastStore } from "@/app/toast-store";
import type * as ConnectionIpcModule from "@/features/connection/connection-ipc";
import { resetConnectionStoreForTests } from "@/features/connection/connection-store";
import {
  resetActiveDeviceStoreForTests,
  useActiveDeviceStore,
} from "@/features/devices/active-device-store";
import { resetLogsSelectionForTests } from "@/features/logs/logs-selection-store";
import type { LogSessionSummary } from "@/features/logs/log-types";
import { SessionsPage } from "@/features/sessions/SessionsPage";
import type {
  SessionLibraryEntry,
  SessionLibraryPage,
  SessionStorageUsage,
} from "@/features/sessions/session-types";

const mocks = vi.hoisted(() => ({
  desktop: true,
  fetchSessionLibrary: vi.fn(),
  renameSession: vi.fn(),
  deleteSession: vi.fn(),
  fetchSessionStorageUsage: vi.fn(),
  searchSessionData: vi.fn(),
  exportSessionArchive: vi.fn(),
  importSessionArchive: vi.fn(),
}));

vi.mock("@/features/connection/connection-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof ConnectionIpcModule>();
  return {
    ...actual,
    isDesktopBackend: () => mocks.desktop,
  };
});

vi.mock("@/features/sessions/session-ipc", () => ({
  fetchSessionLibrary: mocks.fetchSessionLibrary,
  renameSession: mocks.renameSession,
  deleteSession: mocks.deleteSession,
  fetchSessionStorageUsage: mocks.fetchSessionStorageUsage,
  searchSessionData: mocks.searchSessionData,
  exportSessionArchive: mocks.exportSessionArchive,
  importSessionArchive: mocks.importSessionArchive,
}));

function makeSummary(overrides: Partial<LogSessionSummary> = {}): LogSessionSummary {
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
    capabilities: ["logs", "network"],
    startedAtMs: 1_766_500_000_000,
    endedAtMs: null,
    logCount: 12,
    networkCount: 3,
    droppedReported: 0,
    lastLogAtMs: 1_766_500_050_000,
    lastNetworkAtMs: 1_766_500_051_000,
    name: "QA live session",
    status: "live",
    imported: false,
    ...overrides,
  };
}

function makeEntry(overrides: Partial<SessionLibraryEntry> = {}): SessionLibraryEntry {
  return {
    ...makeSummary(),
    diskBytes: 2048,
    ...overrides,
  };
}

function makePage(
  entries: SessionLibraryEntry[],
  overrides: Partial<SessionLibraryPage> = {},
): SessionLibraryPage {
  return {
    entries,
    total: entries.length,
    offset: 0,
    limit: 20,
    hasMore: false,
    ...overrides,
  };
}

function makeUsage(overrides: Partial<SessionStorageUsage> = {}): SessionStorageUsage {
  return {
    databaseBytes: 1_048_576,
    sessionCount: 2,
    logCount: 42,
    networkCount: 7,
    retentionDays: 14,
    maxSessions: 200,
    maxTotalSessionBytes: 536_870_912,
    maxLogsPerSession: 100_000,
    maxRequestsPerSession: 50_000,
    ...overrides,
  };
}

function renderPage() {
  const client = createDesktopQueryClient();
  return render(
    <QueryClientProvider client={client}>
      <SessionsPage />
      <Toaster />
    </QueryClientProvider>,
  );
}

describe("SessionsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.desktop = true;
    resetConnectionStoreForTests();
    resetActiveDeviceStoreForTests();
    resetLogsSelectionForTests();
    useToastStore.setState({ toasts: [] });
    useRouteStore.setState({ route: "sessions" });
    mocks.fetchSessionStorageUsage.mockResolvedValue(makeUsage());
    mocks.fetchSessionLibrary.mockResolvedValue(makePage([]));
    mocks.searchSessionData.mockResolvedValue({
      sessionId: "sess_live",
      query: "checkout",
      logs: [],
      network: [],
      logsTruncated: false,
      networkTruncated: false,
    });
  });

  it("shows a clearly labeled fictional library in browser preview without IPC", async () => {
    mocks.desktop = false;
    const user = userEvent.setup();
    renderPage();

    expect(screen.getByText("Demo fixture")).toBeInTheDocument();
    expect(screen.getByText(/fictional sessions for visual reference only/i)).toBeInTheDocument();
    expect(screen.getByTestId("sessions-table")).toBeInTheDocument();
    expect(screen.getAllByText(/Ledger Lantern \(Demo\)/).length).toBeGreaterThan(0);
    expect(mocks.fetchSessionLibrary).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Import session archive" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete Checkout smoke run" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Export Checkout smoke run" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Open Checkout smoke run" }));
    expect(useRouteStore.getState().route).toBe("logs");
    expect(useActiveDeviceStore.getState().selection).toBeNull();
  });

  it("lists paginated sessions, opens historical sessions, renames and exports", async () => {
    const user = userEvent.setup();
    const live = makeEntry({
      name: "QA live session",
      status: "live",
      startedAtMs: 1_766_600_000_000,
      endedAtMs: null,
    });
    const completed = makeEntry({
      sessionId: "sess_hist",
      name: "Checkout smoke run",
      identityKey: "device-2",
      appName: "Ledger Lantern",
      deviceName: "iPhone 15",
      platform: "ios",
      status: "completed",
      startedAtMs: 1_766_500_000_000,
      endedAtMs: 1_766_500_060_000,
      logCount: 8,
      networkCount: 2,
      diskBytes: 4096,
    });
    mocks.fetchSessionLibrary.mockResolvedValue(makePage([live, completed], { total: 2 }));
    mocks.renameSession.mockResolvedValue(undefined);
    mocks.exportSessionArchive.mockResolvedValue({
      sessionId: "sess_hist",
      path: "/tmp/reactocrown-session.json",
      bytes: 4096,
      logCount: 8,
      networkCount: 2,
      truncated: false,
      exportedAtMs: 1_766_500_100_000,
    });
    renderPage();

    await screen.findByText("QA live session");
    expect(screen.getByText("Checkout smoke run")).toBeInTheDocument();
    expect(screen.getAllByText(/ReactoCrown Playground|Ledger Lantern/).length).toBeGreaterThan(0);
    expect(screen.getByText("Historical")).toBeInTheDocument();
    expect(screen.getByText("Live")).toBeInTheDocument();
    expect(screen.getByText("Showing 1–2 of 2")).toBeInTheDocument();
    expect(screen.getByText("14 days")).toBeInTheDocument();
    expect(screen.getByText("1.00 MB")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete QA live session" })).toBeDisabled();

    // Search debounces into a backend query.
    await user.type(screen.getByRole("textbox", { name: "Search sessions" }), "checkout");
    await waitFor(
      () => {
        expect(mocks.fetchSessionLibrary).toHaveBeenCalledWith(
          expect.objectContaining({ search: "checkout", status: "all", offset: 0, limit: 20 }),
        );
      },
      { timeout: 1500 },
    );

    // Opening a completed session selects it as an explicit historical read-only session.
    await user.click(screen.getByRole("button", { name: "Open Checkout smoke run" }));
    expect(useRouteStore.getState().route).toBe("logs");
    expect(useActiveDeviceStore.getState().selection).toEqual({
      identityKey: "device-2",
      sessionId: "sess_hist",
      historical: true,
    });

    // Rename dialog saves and clears when left blank.
    await user.click(screen.getByRole("button", { name: "Rename Checkout smoke run" }));
    const renameDialog = await screen.findByRole("dialog");
    const nameInput = within(renameDialog).getByRole("textbox", { name: "Session name" });
    await user.clear(nameInput);
    await user.type(nameInput, "Release candidate smoke");
    await user.click(within(renameDialog).getByRole("button", { name: "Save name" }));
    await waitFor(() =>
      expect(mocks.renameSession).toHaveBeenCalledWith("sess_hist", "Release candidate smoke"),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // Export uses the desktop-controlled archive dialog command.
    await user.click(screen.getByRole("button", { name: "Export Checkout smoke run" }));
    await waitFor(() => expect(mocks.exportSessionArchive).toHaveBeenCalledWith("sess_hist"));
    expect(await screen.findByText("Session archive exported")).toBeInTheDocument();
  });

  it("confirms deletions, handles import results and shows invalid import errors", async () => {
    const user = userEvent.setup();
    const completed = makeEntry({
      sessionId: "sess_hist",
      name: "Checkout smoke run",
      status: "completed",
      endedAtMs: 1_766_500_060_000,
    });
    mocks.fetchSessionLibrary.mockResolvedValue(makePage([completed]));
    mocks.deleteSession.mockResolvedValue({
      sessionId: "sess_hist",
      deletedLogs: 12,
      deletedRequests: 3,
    });
    mocks.importSessionArchive
      .mockResolvedValueOnce({
        sessionId: "sess_hist-copy1",
        originalSessionId: "sess_hist",
        duplicate: true,
        session: makeSummary({ sessionId: "sess_hist-copy1", status: "imported", imported: true }),
        logCount: 12,
        networkCount: 3,
        truncated: false,
        importedAtMs: 1_766_500_200_000,
      })
      .mockRejectedValueOnce(
        new Error("The import archive version is not supported by this build."),
      );
    renderPage();
    await screen.findByText("Checkout smoke run");

    // Cancel delete leaves the session untouched.
    await user.click(screen.getByRole("button", { name: "Delete Checkout smoke run" }));
    let dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Delete this session?")).toBeInTheDocument();
    expect(within(dialog).getByText(/not a guarantee of forensic erasure/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.deleteSession).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Delete Checkout smoke run" }));
    dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete session" }));
    await waitFor(() => expect(mocks.deleteSession).toHaveBeenCalledWith("sess_hist"));
    expect(await screen.findByText("Session deleted")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Import session archive" }));
    await waitFor(() => expect(mocks.importSessionArchive).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Session archive imported")).toBeInTheDocument();
    expect(screen.getByText(/duplicate id kept as sess_hist-copy1/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Import session archive" }));
    expect(await screen.findByText("Import failed")).toBeInTheDocument();
    expect(
      screen.getByText(/import archive version is not supported by this build/i),
    ).toBeInTheDocument();
  });
});
