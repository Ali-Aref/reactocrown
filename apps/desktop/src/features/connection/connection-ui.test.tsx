import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ConnectionIpcModule from "@/features/connection/connection-ipc";
import { usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { useToastStore } from "@/app/toast-store";
import { PairingCredentialCard } from "@/features/connection/PairingCredentialCard";
import { ConnectionStatusCard } from "@/features/connection/ConnectionStatusCard";
import { LivePreviewPanel } from "@/features/connection/LivePreviewPanel";
import {
  formatUptime,
  formatCapabilities,
  formatClockFromMs,
  formatPairingExpiry,
  serverStateLabel,
} from "@/features/connection/connection-view";
import { PairingDialog } from "@/features/connection/PairingDialog";
import {
  resetConnectionStoreForTests,
  seedConnectionForTests,
} from "@/features/connection/connection-store";
import type {
  LiveDevice,
  LiveLogPreview,
  ServerStatus,
} from "@/features/connection/connection-types";
import { LogsPage } from "@/features/logs/LogsPage";
import { seedHydratedPreferences } from "@/test/helpers";

const mocks = vi.hoisted(() => ({
  desktop: true,
  invokeStartServer: vi.fn(),
  invokeStopServer: vi.fn(),
  invokeRotatePairingToken: vi.fn(),
  invokeDisconnectDevice: vi.fn(),
  subscribeLive: vi.fn(),
}));

vi.mock("@/features/connection/connection-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof ConnectionIpcModule>();
  return {
    ...actual,
    isDesktopBackend: () => mocks.desktop,
    invokeStartServer: (...args: unknown[]) => mocks.invokeStartServer(...args),
    invokeStopServer: (...args: unknown[]) => mocks.invokeStopServer(...args),
    invokeRotatePairingToken: (...args: unknown[]) => mocks.invokeRotatePairingToken(...args),
    invokeDisconnectDevice: (...args: unknown[]) => mocks.invokeDisconnectDevice(...args),
    subscribeLive: (...args: unknown[]) => mocks.subscribeLive(...args),
  };
});

function makeDevice(overrides: Partial<LiveDevice> = {}): LiveDevice {
  return {
    sessionId: "sess_live_1",
    name: "Pixel 10a",
    clientName: "@reactocrown/react-native",
    clientVersion: "0.1.0",
    platform: "android",
    deviceName: "Pixel 10a",
    deviceId: null,
    appName: "ReactoCrown Playground",
    appVersion: "0.1.0",
    osVersion: "36",
    runtimeVersion: null,
    capabilities: ["logs"],
    status: "connected",
    connectedAtMs: Date.now() - 9000,
    disconnectedAtMs: null,
    lastActivityAtMs: Date.now() - 1000,
    eventsReceived: 2,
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
    startedAtMs: Date.now() - 14_000,
    error: null,
    suggestedPort: null,
    pairing: { token: "rc_fake_pairing_token_123456", expiresAtMs: Date.now() + 1_800_000 },
    devices: [],
    connectedDevices: 0,
    totalEvents: 0,
    totalDropped: 0,
    handshakeAttempts: 0,
    handshakeFailures: 0,
    lastFailure: null,
    connecting: null,
    lastEventAtMs: null,
    ...overrides,
  };
}

function makeLog(overrides: Partial<LiveLogPreview> = {}): LiveLogPreview {
  return {
    id: "evt-1",
    sessionId: "sess_live_1",
    deviceName: "Pixel 10a",
    appName: "ReactoCrown Playground",
    timestamp: 1766544000000,
    receivedAt: 1766544000100,
    level: "info",
    message: "Sample log from ReactoCrown Playground",
    source: "playground",
    truncated: false,
    ...overrides,
  };
}

describe("connection view helpers", () => {
  it("formats expiry, uptime, capabilities and timestamps deterministically", () => {
    const now = 1_000_000_000;
    expect(formatPairingExpiry(now - 1, now)).toEqual({ expired: true, label: "Expired" });
    expect(formatPairingExpiry(now + 30_000, now)).toEqual({
      expired: false,
      label: "Expires in <1m",
    });
    expect(formatPairingExpiry(now + 29 * 60_000, now).label).toBe("Expires in 29m");
    expect(formatPairingExpiry(now + 3_600_000 + 120_000, now).label).toBe("Expires in 1h 2m");
    expect(formatUptime((now as number) - 14_000, now)).toBe("0m 14s");
    expect(formatUptime(now - 3_660_000, now)).toBe("1h 01m");
    expect(formatCapabilities(["logs"])).toBe("logs");
    expect(formatCapabilities(["logs", "network"])).toBe("logs, network");
    expect(formatCapabilities([])).toBe("none reported");
    expect(formatClockFromMs(0)).toBe("—");
    expect(serverStateLabel(null)).toBe("Server unavailable");
  });
});

describe("connection UI states", () => {
  beforeEach(() => {
    mocks.desktop = true;
    vi.clearAllMocks();
    useToastStore.setState({ toasts: [] });
    resetConnectionStoreForTests();
    seedHydratedPreferences({ workspace: "welcome", port: 9090 });
  });

  it("reveals, masks and copies the pairing credential and regenerates it", async () => {
    const user = userEvent.setup();
    const status = makeStatus();
    seedConnectionForTests({ mode: "desktop", status });
    mocks.invokeRotatePairingToken.mockResolvedValue(
      makeStatus({
        pairing: { token: "rc_rotated_new_token", expiresAtMs: status.pairing.expiresAtMs },
      }),
    );
    render(<PairingCredentialCard />);

    expect(screen.getByTestId("pairing-token")).toHaveTextContent("rc_••••");
    expect(screen.getByTestId("pairing-token")).not.toHaveTextContent(status.pairing.token);
    await user.click(screen.getByRole("button", { name: "Show pairing credential" }));
    expect(screen.getByTestId("pairing-token")).toHaveTextContent(status.pairing.token);
    await user.click(screen.getByRole("button", { name: "Copy pairing credential" }));
    expect(await navigator.clipboard.readText()).toBe(status.pairing.token);
    expect(useToastStore.getState().toasts.at(-1)?.title).toBe("pairing credential copied");

    await user.click(screen.getByRole("button", { name: "Regenerate pairing credential" }));
    expect(mocks.invokeRotatePairingToken).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Expires in/)).toBeInTheDocument();
    // New token is masked again after rotation.
    expect(await screen.findByTestId("pairing-token")).toHaveTextContent("rc_••••");
  });

  it("shows desktop-only pairing messaging in browser preview", () => {
    mocks.desktop = false;
    seedConnectionForTests({ mode: "preview", status: null });
    render(<PairingCredentialCard />);
    expect(screen.getByText("Desktop app")).toBeInTheDocument();
    expect(screen.getByText(/Browser preview never starts a server/)).toBeInTheDocument();
    expect(screen.queryByTestId("pairing-token")).not.toBeInTheDocument();
  });

  it("shows the waiting state, live connected device and bounded log preview", async () => {
    const user = userEvent.setup();
    const waiting = makeStatus({ startedAtMs: Date.now(), handshakeAttempts: 1 });
    seedConnectionForTests({ mode: "desktop", status: waiting });
    const { rerender } = render(<ConnectionStatusCard />);
    expect(screen.getByText("Waiting for a connection")).toBeInTheDocument();
    expect(screen.getByText(/0 devices · 1 attempts · server up/)).toBeInTheDocument();
    expect(
      screen.getByText(/Start the app with the ReactoCrown SDK installed/),
    ).toBeInTheDocument();

    const device = makeDevice();
    const log = makeLog();
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        devices: [device],
        connectedDevices: 1,
        totalEvents: 1,
        handshakeAttempts: 2,
        lastEventAtMs: log.receivedAt,
      }),
      liveLogs: [log],
      receivedLiveLogs: 1,
    });
    rerender(<ConnectionStatusCard />);
    expect(screen.getByText("Pixel 10a connected")).toBeInTheDocument();
    expect(
      screen.getAllByText(/ReactoCrown Playground 0\.1\.0 · android · OS 36 · client 0\.1\.0/)
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getByText("Capabilities reported: logs")).toBeInTheDocument();
    const preview = screen.getByRole("list", { name: "Live log preview" });
    expect(within(preview).getByText("Sample log from ReactoCrown Playground")).toBeInTheDocument();
    expect(
      screen.getByText(/full persistent Logs inspector arrives in Sprint 03/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open Logs" }));
    expect(useRouteStore.getState().route).toBe("logs");
  });

  it("shows a connecting card while a handshake is in progress", () => {
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        connecting: { clientName: "@reactocrown/react-native", startedAtMs: Date.now() },
      }),
    });
    render(<ConnectionStatusCard />);
    expect(screen.getByText("Connecting to @reactocrown/react-native…")).toBeInTheDocument();
    expect(screen.getByText(/Verifying the pairing credential/)).toBeInTheDocument();
  });

  it("shows the failed handshake state with a safe rejection message", () => {
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        handshakeFailures: 1,
        handshakeAttempts: 1,
        lastFailure: {
          code: "unauthorized",
          message: "Pairing credential was rejected.",
          atMs: Date.now(),
        },
      }),
    });
    render(<ConnectionStatusCard />);
    expect(screen.getByText("Connection failed")).toBeInTheDocument();
    expect(screen.getByText("Pairing credential was rejected.")).toBeInTheDocument();
    expect(screen.getByText(/Rejected attempts are rate-limited/)).toBeInTheDocument();
  });

  it("shows the port-in-use state and saves the chosen replacement port", async () => {
    const user = userEvent.setup();
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        state: "port_in_use",
        error: "Another process is listening on this port.",
        suggestedPort: 9091,
        startedAtMs: null,
      }),
    });
    mocks.invokeStartServer.mockResolvedValue(
      makeStatus({ port: 9091, address: "ws://127.0.0.1:9091", suggestedPort: null }),
    );
    render(<ConnectionStatusCard />);
    expect(screen.getByText("Port 9090 is already in use")).toBeInTheDocument();
    expect(screen.getByText("Another process is listening on this port.")).toBeInTheDocument();
    expect(screen.getByLabelText("New listening port")).toHaveValue("9091");
    await user.click(screen.getByRole("button", { name: "Use port 9091" }));
    expect(usePreferencesStore.getState().preferences.port).toBe(9091);
    expect(mocks.invokeStartServer).toHaveBeenCalledWith(9091);
    expect(await screen.findByText(/ws:\/\/127\.0\.0\.1:9091/)).toBeInTheDocument();
    expect(useToastStore.getState().toasts.at(-1)?.title).toBe("Listening port saved as 9091");
  });

  it("renders pairing instructions in the modal dialog", async () => {
    const user = userEvent.setup();
    const status = makeStatus();
    seedConnectionForTests({ mode: "desktop", status });
    const onOpenChange = vi.fn();
    render(<PairingDialog open onOpenChange={onOpenChange} />);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Pair your development app")).toBeInTheDocument();
    expect(within(dialog).getByText("ws://127.0.0.1:9090")).toBeInTheDocument();
    expect(within(dialog).getAllByText("adb reverse tcp:9090 tcp:9090").length).toBeGreaterThan(0);
    expect(
      within(dialog).getByText(/Local-network connections are not available/),
    ).toBeInTheDocument();
    const token = within(dialog).getByTestId("pairing-token");
    expect(token).toHaveTextContent("rc_••••");
    expect(token).not.toHaveTextContent(status.pairing.token);
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("Live log preview in Logs", () => {
  beforeEach(() => {
    mocks.desktop = true;
    vi.clearAllMocks();
    useToastStore.setState({ toasts: [] });
    resetConnectionStoreForTests();
    seedHydratedPreferences({ workspace: "demo", port: 9090 });
  });

  it("shows real live logs separately from the fictional demo fixture", () => {
    const device = makeDevice();
    const log = makeLog();
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        devices: [device],
        connectedDevices: 1,
        totalEvents: 1,
        totalDropped: 3,
      }),
      liveLogs: [log],
      receivedLiveLogs: 1,
    });
    render(<LogsPage />);
    const panel = screen.getByTestId("live-preview-panel");
    expect(within(panel).getByText("Live preview")).toBeInTheDocument();
    expect(within(panel).getByText("Authenticated")).toBeInTheDocument();
    expect(
      within(panel).getByText(/Pixel 10a · ReactoCrown Playground · android/),
    ).toBeInTheDocument();
    expect(within(panel).getByText("Sample log from ReactoCrown Playground")).toBeInTheDocument();
    expect(
      within(panel).getByText(/3 events reported dropped by the SDK queue/),
    ).toBeInTheDocument();
    // Demo fixture table remains clearly separate and labeled.
    expect(screen.getByTestId("logs-table")).toBeInTheDocument();
    expect(screen.getAllByText(/Demo fixture/).length).toBeGreaterThan(0);
  });

  it("shows an empty connected preview before the first log arrives", () => {
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({ devices: [makeDevice()], connectedDevices: 1 }),
    });
    render(<LivePreviewPanel />);
    expect(screen.getByText(/Press “Send sample log”/)).toBeInTheDocument();
  });

  it("stays hidden in browser preview and with no live devices", () => {
    mocks.desktop = false;
    seedConnectionForTests({ mode: "preview", status: null });
    const { container } = render(<LivePreviewPanel />);
    expect(container).toBeEmptyDOMElement();

    mocks.desktop = true;
    seedConnectionForTests({ mode: "desktop", status: makeStatus() });
    const { container: second } = render(<LivePreviewPanel />);
    expect(second).toBeEmptyDOMElement();
    void act;
  });
});
