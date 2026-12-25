import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LiveUpdate, ServerStatus } from "@/features/connection/connection-types";

const mocks = vi.hoisted(() => ({
  desktop: true,
  unsubscribe: vi.fn(),
  onUpdate: null as ((update: LiveUpdate) => void) | null,
  subscribeLive: vi.fn(),
  fetchServerStatus: vi.fn(),
  invokeStartServer: vi.fn(),
  invokeStopServer: vi.fn(),
  invokeRotatePairingToken: vi.fn(),
  invokeDisconnectDevice: vi.fn(),
  invokeRenameDevice: vi.fn(),
  invokeRevokeDeviceIdentity: vi.fn(),
  invokeRestoreDeviceIdentity: vi.fn(),
  invokeClearAllLocalData: vi.fn(),
}));

vi.mock("@/features/connection/connection-ipc", () => ({
  isDesktopBackend: () => mocks.desktop,
  fetchServerStatus: (...args: unknown[]) => mocks.fetchServerStatus(...args),
  subscribeLive: (...args: unknown[]) => mocks.subscribeLive(...args),
  invokeStartServer: (...args: unknown[]) => mocks.invokeStartServer(...args),
  invokeStopServer: (...args: unknown[]) => mocks.invokeStopServer(...args),
  invokeRotatePairingToken: (...args: unknown[]) => mocks.invokeRotatePairingToken(...args),
  invokeDisconnectDevice: (...args: unknown[]) => mocks.invokeDisconnectDevice(...args),
  invokeRenameDevice: (...args: unknown[]) => mocks.invokeRenameDevice(...args),
  invokeRevokeDeviceIdentity: (...args: unknown[]) => mocks.invokeRevokeDeviceIdentity(...args),
  invokeRestoreDeviceIdentity: (...args: unknown[]) => mocks.invokeRestoreDeviceIdentity(...args),
  invokeClearAllLocalData: (...args: unknown[]) => mocks.invokeClearAllLocalData(...args),
}));

import { useToastStore } from "@/app/toast-store";
import {
  resetConnectionStoreForTests,
  useConnectionStore,
} from "@/features/connection/connection-store";

function makeStatus(overrides: Partial<ServerStatus> = {}): ServerStatus {
  return {
    state: "running",
    port: 9090,
    address: "ws://127.0.0.1:9090",
    protocolVersion: 1,
    serverVersion: "0.1.0",
    startedAtMs: Date.now(),
    error: null,
    suggestedPort: null,
    pairing: { token: "rc_fake_pairing_token", expiresAtMs: Date.now() + 1_800_000 },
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
    revokedIdentities: [],
    ...overrides,
  };
}

function makeLog(index: number) {
  return {
    id: `evt-${index}`,
    sessionId: "sess_test",
    deviceName: "Pixel 8",
    appName: "ReactoCrown Playground",
    timestamp: 1766544000000 + index,
    receivedAt: 1766544000000 + index,
    level: "info" as const,
    message: `live ${index}`,
    source: "test",
    truncated: false,
  };
}

describe("connection store desktop bridge", () => {
  beforeEach(() => {
    mocks.desktop = true;
    mocks.onUpdate = null;
    mocks.unsubscribe.mockReset();
    mocks.subscribeLive.mockReset();
    mocks.fetchServerStatus.mockReset();
    mocks.invokeStartServer.mockReset();
    mocks.invokeStopServer.mockReset();
    mocks.invokeRotatePairingToken.mockReset();
    mocks.invokeDisconnectDevice.mockReset();
    mocks.invokeRenameDevice.mockReset();
    mocks.invokeRevokeDeviceIdentity.mockReset();
    mocks.invokeRestoreDeviceIdentity.mockReset();
    mocks.invokeClearAllLocalData.mockReset();
    useToastStore.setState({ toasts: [] });
    resetConnectionStoreForTests();
  });

  it("subscribes before fetching status and applies live updates with bounded preview", async () => {
    const status = makeStatus();
    mocks.subscribeLive.mockImplementation(async (onUpdate: (update: LiveUpdate) => void) => {
      mocks.onUpdate = onUpdate;
      return mocks.unsubscribe;
    });
    mocks.fetchServerStatus.mockResolvedValue(status);

    await useConnectionStore.getState().initialize();
    expect(mocks.subscribeLive).toHaveBeenCalledTimes(1);
    expect(mocks.fetchServerStatus).toHaveBeenCalledTimes(1);
    expect(useConnectionStore.getState()).toMatchObject({
      mode: "desktop",
      status,
      bridgeError: null,
    });

    // Calling initialize again is idempotent while the bridge is attached.
    await useConnectionStore.getState().initialize();
    expect(mocks.subscribeLive).toHaveBeenCalledTimes(1);

    mocks.onUpdate!({
      kind: "logs",
      events: Array.from({ length: 150 }, (_, i) => makeLog(i)),
      dropped: 2,
    });
    expect(useConnectionStore.getState().liveLogs).toHaveLength(150);
    expect(useConnectionStore.getState().receivedLiveLogs).toBe(152);
    expect(useConnectionStore.getState().lostLiveLogs).toBe(2);

    mocks.onUpdate!({
      kind: "logs",
      events: Array.from({ length: 120 }, (_, i) => makeLog(i + 150)),
      dropped: 0,
    });
    expect(useConnectionStore.getState().liveLogs).toHaveLength(200);
    expect(useConnectionStore.getState().liveLogs[0]?.id).toBe("evt-70");

    const updated = makeStatus({ connectedDevices: 1 });
    mocks.onUpdate!({ kind: "status", status: updated });
    expect(useConnectionStore.getState().status).toBe(updated);

    const snapshotLogs = [makeLog(0)];
    mocks.onUpdate!({
      kind: "snapshot",
      status: makeStatus({ totalEvents: 1 }),
      events: snapshotLogs,
    });
    expect(useConnectionStore.getState().liveLogs).toEqual(snapshotLogs);
    expect(useConnectionStore.getState().receivedLiveLogs).toBe(1);
    expect(useConnectionStore.getState().lostLiveLogs).toBe(0);

    mocks.onUpdate!({ kind: "state", events: 1 });
    mocks.onUpdate!({ kind: "storage", events: 2 });
    mocks.onUpdate!({ kind: "queries", events: 3 });
    mocks.onUpdate!({ kind: "navigation", events: 4 });
    expect(useConnectionStore.getState().receivedStateEvents).toBe(1);
    expect(useConnectionStore.getState().liveStateRevision).toBe(1);
    expect(useConnectionStore.getState().receivedStorageEvents).toBe(2);
    expect(useConnectionStore.getState().liveStorageRevision).toBe(1);
    expect(useConnectionStore.getState().receivedQueryEvents).toBe(3);
    expect(useConnectionStore.getState().liveQueryRevision).toBe(1);
    expect(useConnectionStore.getState().receivedNavigationEvents).toBe(4);
    expect(useConnectionStore.getState().liveNavigationRevision).toBe(1);

    mocks.onUpdate!({ kind: "commands", events: 2 });
    expect(useConnectionStore.getState().receivedCommandEvents).toBe(2);
    expect(useConnectionStore.getState().liveCommandRevision).toBe(1);
  });

  it("stays preview-only without a desktop backend", async () => {
    mocks.desktop = false;
    await useConnectionStore.getState().initialize();
    expect(mocks.subscribeLive).not.toHaveBeenCalled();
    expect(useConnectionStore.getState().mode).toBe("preview");
    await useConnectionStore.getState().restartServer(9191);
    expect(mocks.invokeStartServer).not.toHaveBeenCalled();
  });

  it("surfaces bridge failures with a safe message and allows retry after reset", async () => {
    mocks.subscribeLive.mockRejectedValue(new Error("ipc bridge offline"));
    await useConnectionStore.getState().initialize();
    expect(useConnectionStore.getState().mode).toBe("error");
    expect(useConnectionStore.getState().bridgeError).toBe("ipc bridge offline");

    mocks.subscribeLive.mockImplementation(async (onUpdate: (update: LiveUpdate) => void) => {
      mocks.onUpdate = onUpdate;
      return mocks.unsubscribe;
    });
    mocks.fetchServerStatus.mockResolvedValue(makeStatus());
    await useConnectionStore.getState().initialize();
    expect(useConnectionStore.getState().mode).toBe("desktop");
    expect(useConnectionStore.getState().bridgeError).toBeNull();
  });

  it("updates status for restart, stop, rotate and disconnect actions", async () => {
    const base = makeStatus();
    mocks.subscribeLive.mockResolvedValue(mocks.unsubscribe);
    mocks.fetchServerStatus.mockResolvedValue(base);
    await useConnectionStore.getState().initialize();

    const restarted = makeStatus({ port: 9191, address: "ws://127.0.0.1:9191" });
    mocks.invokeStartServer.mockResolvedValue(restarted);
    await useConnectionStore.getState().restartServer(9191);
    expect(mocks.invokeStartServer).toHaveBeenCalledWith(9191);
    expect(useConnectionStore.getState().status?.port).toBe(9191);

    const stopped = makeStatus({ state: "stopped" });
    mocks.invokeStopServer.mockResolvedValue(stopped);
    await useConnectionStore.getState().stopServer();
    expect(useConnectionStore.getState().status?.state).toBe("stopped");

    const rotated = makeStatus({
      pairing: { token: "rc_rotated", expiresAtMs: base.pairing.expiresAtMs },
    });
    mocks.invokeRotatePairingToken.mockResolvedValue(rotated);
    await useConnectionStore.getState().rotatePairingToken();
    expect(useConnectionStore.getState().status?.pairing.token).toBe("rc_rotated");
    expect(useToastStore.getState().toasts.at(-1)?.title).toBe("Pairing credential regenerated");

    const disconnected = makeStatus({ connectedDevices: 0 });
    mocks.invokeDisconnectDevice.mockResolvedValue(disconnected);
    await useConnectionStore.getState().disconnectDevice("sess_test");
    expect(mocks.invokeDisconnectDevice).toHaveBeenCalledWith("sess_test");
    expect(useConnectionStore.getState().status?.connectedDevices).toBe(0);

    const revoked = makeStatus({ revokedIdentities: ["device-1"] });
    mocks.invokeRevokeDeviceIdentity.mockResolvedValue(revoked);
    expect(await useConnectionStore.getState().revokeDeviceIdentity("device-1")).toBe(true);
    expect(mocks.invokeRevokeDeviceIdentity).toHaveBeenCalledWith("device-1");
    expect(useConnectionStore.getState().status?.revokedIdentities).toEqual(["device-1"]);
    expect(useToastStore.getState().toasts.at(-1)?.title).toBe("Device authorization revoked");

    const restored = makeStatus({ revokedIdentities: [] });
    mocks.invokeRestoreDeviceIdentity.mockResolvedValue(restored);
    expect(await useConnectionStore.getState().restoreDeviceIdentity("device-1")).toBe(true);
    expect(useToastStore.getState().toasts.at(-1)?.title).toBe("Device authorization restored");

    mocks.invokeClearAllLocalData.mockResolvedValue({
      deletedSessions: 2,
      deletedLogs: 10,
      deletedNetworkRequests: 3,
      deletedDeviceAliases: 1,
      deletedApplications: 2,
      deletedDevices: 2,
      clearedAtMs: Date.now(),
    });
    expect(await useConnectionStore.getState().clearAllLocalData()).toBe(true);
    expect(useToastStore.getState().toasts.at(-1)?.title).toBe("Local captured data deleted");
  });

  it("turns action failures into error toasts without corrupting the last snapshot", async () => {
    const base = makeStatus();
    mocks.subscribeLive.mockResolvedValue(mocks.unsubscribe);
    mocks.fetchServerStatus.mockResolvedValue(base);
    await useConnectionStore.getState().initialize();

    mocks.invokeStartServer.mockRejectedValue(new Error("Port 80 is not allowed."));
    await useConnectionStore.getState().restartServer(80);
    expect(useConnectionStore.getState().status).toEqual(base);
    expect(useConnectionStore.getState().bridgeError).toBe("Port 80 is not allowed.");
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
      title: "Server restart failed",
      variant: "error",
    });
  });
});
