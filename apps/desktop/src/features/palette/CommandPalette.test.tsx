import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useRouteStore } from "@/app/router";
import {
  resetWorkspaceTargetStoreForTests,
  useWorkspaceTargetStore,
} from "@/app/workspace-target-store";
import type * as ConnectionIpcModule from "@/features/connection/connection-ipc";
import {
  resetLogsSelectionForTests,
  useLogsSelectionStore,
} from "@/features/logs/logs-selection-store";
import { CommandPalette } from "@/features/palette/CommandPalette";

const mocks = vi.hoisted(() => ({
  desktop: true,
  fetchSessionLibrary: vi.fn(),
  searchSessionData: vi.fn(),
}));

vi.mock("@/features/connection/connection-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof ConnectionIpcModule>();
  return { ...actual, isDesktopBackend: () => mocks.desktop };
});

vi.mock("@/features/sessions/session-ipc", () => ({
  fetchSessionLibrary: mocks.fetchSessionLibrary,
  searchSessionData: mocks.searchSessionData,
}));

describe("CommandPalette scoped search navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.desktop = true;
    useRouteStore.setState({ route: "logs" });
    resetWorkspaceTargetStoreForTests();
    resetLogsSelectionForTests();
    useLogsSelectionStore.setState({
      context: {
        sessionId: "sess_live",
        appName: "Ledger Lantern",
        appVersion: "1.0.0",
        deviceName: "Pixel 8",
        platform: "android",
        startedAtMs: 1_000,
        logCount: 2,
        networkCount: 1,
        isDemo: false,
        isLive: true,
      },
    });
    mocks.fetchSessionLibrary.mockResolvedValue({
      entries: [
        {
          sessionId: "sess_old",
          name: "Checkout smoke run",
          appName: "Ledger Lantern",
          appVersion: "1.0.0",
          deviceName: "Pixel 8",
          platform: "android",
          clientName: "@reactocrown/react-native",
          clientVersion: "0.1.0",
          startedAtMs: 1_000,
          endedAtMs: 2_000,
          logCount: 2,
          networkCount: 1,
          droppedReported: 0,
          lastLogAtMs: 1_500,
          lastNetworkAtMs: 1_600,
          status: "completed",
          imported: false,
          diskBytes: 1024,
        },
      ],
      total: 1,
      offset: 0,
      limit: 5,
      hasMore: false,
    });
    mocks.searchSessionData.mockResolvedValue({
      sessionId: "sess_live",
      query: "checkout",
      logs: [
        {
          eventId: "evt_checkout",
          timestampMs: 1_500,
          level: "error",
          source: "checkout/api",
          messagePreview: "checkout totals mismatch",
          previewTruncated: false,
        },
      ],
      network: [
        {
          requestId: "req_checkout",
          method: "POST",
          url: "http://127.0.0.1:7070/v1/checkout?retry=1",
          state: "success",
          statusCode: 500,
          startedAtMs: 1_600,
        },
      ],
      logsTruncated: false,
      networkTruncated: false,
    });
  });

  it("shows separate Sessions, Logs and Network Requests result groups and opens exact targets", async () => {
    const user = userEvent.setup();
    render(<CommandPalette open onOpenChange={() => undefined} onOpenDevices={() => undefined} />);

    await screen.findByRole("option", { name: /Open session · Checkout smoke run/ });
    const input = screen.getByRole("combobox", { name: "Search commands" });
    await user.type(input, "checkout");

    const logOption = await screen.findByRole("option", {
      name: /checkout totals mismatch/,
    });
    const networkOption = await screen.findByRole("option", {
      name: /POST \/v1\/checkout/,
    });
    expect(screen.getByRole("group", { name: "Sessions" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Logs" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Network Requests" })).toBeInTheDocument();
    await waitFor(() =>
      expect(mocks.searchSessionData).toHaveBeenCalledWith("sess_live", "checkout", 5),
    );

    await user.click(logOption);
    expect(useWorkspaceTargetStore.getState().logTarget).toEqual({
      sessionId: "sess_live",
      eventId: "evt_checkout",
    });
    expect(useRouteStore.getState().route).toBe("logs");

    await user.click(networkOption);
    expect(useWorkspaceTargetStore.getState().networkTarget).toEqual({
      sessionId: "sess_live",
      requestId: "req_checkout",
    });
    expect(useRouteStore.getState().route).toBe("network-requests");

    // Session results remain a separate navigation group and open the historical session.
    const sessionOption = screen.getByRole("option", {
      name: /Open session · Checkout smoke run/,
    });
    await user.click(sessionOption);
    expect(useRouteStore.getState().route).toBe("logs");
  });

  it("does not call desktop search IPC in browser preview", async () => {
    mocks.desktop = false;
    render(<CommandPalette open onOpenChange={() => undefined} onOpenDevices={() => undefined} />);
    expect(mocks.fetchSessionLibrary).not.toHaveBeenCalled();
    expect(mocks.searchSessionData).not.toHaveBeenCalled();
  });
});
