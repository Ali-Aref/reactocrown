import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ConnectionIpcModule from "@/features/connection/connection-ipc";
import { useRouteStore } from "@/app/router";
import { useToastStore } from "@/app/toast-store";
import { DeviceDialog } from "@/features/devices/DeviceDialog";
import {
  resetConnectionStoreForTests,
  seedConnectionForTests,
} from "@/features/connection/connection-store";
import type { LiveDevice, ServerStatus } from "@/features/connection/connection-types";
import { seedHydratedPreferences } from "@/test/helpers";

const mocks = vi.hoisted(() => ({
  desktop: true,
  invokeStopServer: vi.fn(),
  invokeStartServer: vi.fn(),
  invokeDisconnectDevice: vi.fn(),
  invokeRotatePairingToken: vi.fn(),
}));

vi.mock("@/features/connection/connection-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof ConnectionIpcModule>();
  return {
    ...actual,
    isDesktopBackend: () => mocks.desktop,
    invokeStopServer: (...args: unknown[]) => mocks.invokeStopServer(...args),
    invokeStartServer: (...args: unknown[]) => mocks.invokeStartServer(...args),
    invokeDisconnectDevice: (...args: unknown[]) => mocks.invokeDisconnectDevice(...args),
    invokeRotatePairingToken: (...args: unknown[]) => mocks.invokeRotatePairingToken(...args),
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
    deviceId: "RZCYA091YPV",
    appName: "ReactoCrown Playground",
    appVersion: "0.1.0",
    osVersion: "16",
    runtimeVersion: null,
    capabilities: ["logs"],
    status: "connected",
    connectedAtMs: Date.now() - 12_000,
    disconnectedAtMs: null,
    lastActivityAtMs: Date.now() - 1000,
    eventsReceived: 3,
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
    pairing: { token: "rc_dev_pairing_token", expiresAtMs: Date.now() + 1_800_000 },
    devices: [makeDevice()],
    connectedDevices: 1,
    totalEvents: 3,
    totalDropped: 0,
    handshakeAttempts: 2,
    handshakeFailures: 0,
    lastFailure: null,
    connecting: null,
    lastEventAtMs: Date.now() - 1000,
    storage: null,
    ...overrides,
  };
}

describe("DeviceDialog with live desktop state", () => {
  beforeEach(() => {
    mocks.desktop = true;
    vi.clearAllMocks();
    useToastStore.setState({ toasts: [] });
    resetConnectionStoreForTests();
    useRouteStore.setState({ route: "logs" });
    seedHydratedPreferences({ workspace: "demo", port: 9090 });
  });

  it("lists a live device with identity, capabilities, pairing and server controls", async () => {
    const user = userEvent.setup();
    const status = makeStatus({
      devices: [
        makeDevice(),
        makeDevice({
          sessionId: "sess_old",
          status: "disconnected",
          disconnectedAtMs: Date.now() - 60_000,
        }),
      ],
    });
    seedConnectionForTests({ mode: "desktop", status });
    mocks.invokeStopServer.mockResolvedValue(
      makeStatus({ state: "stopped", devices: [], connectedDevices: 0 }),
    );

    render(<DeviceDialog open onOpenChange={() => undefined} />);
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText("Local server running · ws://127.0.0.1:9090"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/protocol v1/)).toBeInTheDocument();
    expect(
      within(dialog).getByText("2 devices · 1 connected · 1 disconnected"),
    ).toBeInTheDocument();
    expect(within(dialog).getAllByText("Pixel 10a").length).toBeGreaterThan(0);
    expect(
      within(dialog).getAllByText(
        /ReactoCrown Playground 0\.1\.0 · android · OS 16 · client 0\.1\.0/,
      ).length,
    ).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("RZCYA091YPV").length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("logs").length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText(/3 events/).length).toBeGreaterThan(0);
    expect(within(dialog).getByTestId("pairing-token")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Stop server" }));
    await waitFor(() => expect(mocks.invokeStopServer).toHaveBeenCalledTimes(1));
    expect(await within(dialog).findByText("Local server stopped")).toBeInTheDocument();
  });

  it("disconnects a live device and keeps historical rows readable", async () => {
    const user = userEvent.setup();
    seedConnectionForTests({ mode: "desktop", status: makeStatus() });
    const disconnected = makeDevice({
      status: "disconnected",
      disconnectedAtMs: Date.now(),
    });
    mocks.invokeDisconnectDevice.mockResolvedValue(
      makeStatus({ devices: [disconnected], connectedDevices: 0 }),
    );

    render(<DeviceDialog open onOpenChange={() => undefined} />);
    await user.click(screen.getByRole("button", { name: "Disconnect Pixel 10a" }));
    await waitFor(() => expect(mocks.invokeDisconnectDevice).toHaveBeenCalledWith("sess_live_1"));
    expect(await screen.findByText(/disconnected at/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Disconnect Pixel 10a" })).not.toBeInTheDocument();
  });

  it("shows the last rejected handshake in the dialog", () => {
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        devices: [],
        connectedDevices: 0,
        handshakeAttempts: 1,
        handshakeFailures: 1,
        lastFailure: {
          code: "unauthorized",
          message: "Pairing credential was rejected.",
          atMs: Date.now(),
        },
      }),
    });
    render(<DeviceDialog open onOpenChange={() => undefined} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Pairing credential was rejected.");
    expect(screen.getByText("No live devices connected")).toBeInTheDocument();
  });
});
