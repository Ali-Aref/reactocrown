import { describe, expect, it } from "vitest";
import type { LiveDevice, ServerStatus } from "@/features/connection/connection-types";
import type { LogSessionSummary } from "@/features/logs/log-types";
import {
  capabilityIndicators,
  effectiveDeviceName,
  resolveActiveLiveDevice,
  resolveActiveStoredSession,
  resolveDeviceConnectionState,
  resolveDeviceIdentityKey,
} from "@/features/devices/device-context";

function device(overrides: Partial<LiveDevice> = {}): LiveDevice {
  return {
    sessionId: "sess-a",
    identityKey: "identity-a",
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
    runtimeVersion: null,
    capabilities: ["logs", "network"],
    status: "connected",
    connectedAtMs: 1_000,
    disconnectedAtMs: null,
    lastActivityAtMs: 2_000,
    eventsReceived: 3,
    droppedReported: 0,
    ...overrides,
  };
}

function session(overrides: Partial<LogSessionSummary> = {}): LogSessionSummary {
  return {
    sessionId: "sess-old-a",
    identityKey: "identity-a",
    deviceAlias: null,
    appName: "App A",
    appVersion: "1.0.0",
    deviceName: "Pixel A",
    platform: "android",
    osVersion: "15",
    clientName: "@reactocrown/react-native",
    clientVersion: "0.1.0",
    startedAtMs: 100,
    endedAtMs: 900,
    logCount: 3,
    networkCount: 1,
    droppedReported: 0,
    lastLogAtMs: 800,
    lastNetworkAtMs: 850,
    capabilities: ["logs"],
    ...overrides,
  };
}

function status(overrides: Partial<ServerStatus> = {}): ServerStatus {
  return {
    state: "running",
    port: 9090,
    address: "ws://127.0.0.1:9090",
    protocolVersion: 1,
    serverVersion: "0.1.0",
    startedAtMs: 1,
    error: null,
    suggestedPort: null,
    pairing: { token: "rc_test", expiresAtMs: 1_800_000 },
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

describe("device context helpers", () => {
  it("resolves stable identity and local display alias deterministically", () => {
    expect(resolveDeviceIdentityKey(device({ identityKey: undefined, deviceId: "device-x" }))).toBe(
      "device-x",
    );
    expect(
      resolveDeviceIdentityKey(
        device({ identityKey: undefined, deviceId: null, deviceName: "Phone", platform: "ios" }),
      ),
    ).toBe("Phone|ios");
    expect(effectiveDeviceName(device({ localAlias: "QA Phone" }))).toBe("QA Phone");
    expect(effectiveDeviceName(device({ localAlias: "  ", deviceName: "Pixel A" }))).toBe(
      "Pixel A",
    );
  });

  it("follows the newest connected device by default and respects an explicit selection", () => {
    const older = device({ sessionId: "sess-old", identityKey: "id-old", connectedAtMs: 100 });
    const newer = device({ sessionId: "sess-new", identityKey: "id-new", connectedAtMs: 200 });
    const currentStatus = status({ devices: [older, newer], connectedDevices: 2 });
    expect(resolveActiveLiveDevice(currentStatus, null)?.sessionId).toBe("sess-new");
    expect(
      resolveActiveLiveDevice(currentStatus, { identityKey: "id-old", sessionId: "sess-old" })
        ?.sessionId,
    ).toBe("sess-old");
    expect(
      resolveActiveLiveDevice(currentStatus, { identityKey: "id-offline", sessionId: null }),
    ).toBeNull();
  });

  it("follows a reconnect under the same identity to the new session", () => {
    const old = device({
      sessionId: "sess-old",
      identityKey: "id-a",
      status: "disconnected",
      disconnectedAtMs: 500,
    });
    const reconnected = device({
      sessionId: "sess-new",
      identityKey: "id-a",
      connectedAtMs: 900,
    });
    const currentStatus = status({ devices: [old, reconnected], connectedDevices: 1 });
    expect(
      resolveActiveLiveDevice(currentStatus, { identityKey: "id-a", sessionId: "sess-old" })
        ?.sessionId,
    ).toBe("sess-new");
  });

  it("distinguishes connected, reconnecting and disconnected states", () => {
    const disconnected = device({ status: "disconnected", identityKey: "id-a" });
    expect(resolveDeviceConnectionState(disconnected, status())).toBe("disconnected");
    const reconnectingStatus = status({
      connecting: { clientName: "@reactocrown/react-native", startedAtMs: 10, identityKey: "id-a" },
    });
    expect(resolveDeviceConnectionState(disconnected, reconnectingStatus)).toBe("reconnecting");
    expect(resolveDeviceConnectionState(device(), reconnectingStatus)).toBe("connected");
  });

  it("resolves stored history by exact session, then identity, and never another device", () => {
    const stored = [
      session({ sessionId: "sess-new-a", startedAtMs: 500 }),
      session({ sessionId: "sess-new-b", identityKey: "identity-b" }),
    ].sort((left, right) => right.startedAtMs - left.startedAtMs);
    expect(
      resolveActiveStoredSession(stored, null, {
        identityKey: "identity-a",
        sessionId: "sess-old-a",
      })?.sessionId,
    ).toBe("sess-new-a");
    expect(
      resolveActiveStoredSession(stored, null, {
        identityKey: "identity-a",
        sessionId: "sess-new-b",
      })?.sessionId,
    ).toBe("sess-new-b");
    expect(
      resolveActiveStoredSession(stored, null, {
        identityKey: "identity-missing",
        sessionId: null,
      }),
    ).toBeNull();
  });

  it("reports unavailable first-party capabilities explicitly", () => {
    const indicators = capabilityIndicators(device({ capabilities: ["logs", "state"] }));
    expect(indicators.find((item) => item.capability === "logs")?.available).toBe(true);
    expect(indicators.find((item) => item.capability === "state")?.available).toBe(true);
    expect(indicators.find((item) => item.capability === "network")?.available).toBe(false);
    expect(indicators.find((item) => item.capability === "navigation")?.available).toBe(false);
  });
});
