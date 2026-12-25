import type { Capability } from "@reactocrown/protocol";
import type { LiveDevice, ServerStatus } from "@/features/connection/connection-types";
import { CAPABILITY_LABELS } from "@/features/connection/connection-view";
import type { LogSessionSummary } from "@/features/logs/log-types";
import type { DeviceSelection } from "@/features/devices/active-device-store";

export const ALL_CAPABILITIES: readonly Capability[] = [
  "logs",
  "network",
  "state",
  "storage",
  "queries",
  "navigation",
  "commands",
];

export type DeviceConnectionState = "connected" | "reconnecting" | "disconnected";

export interface CapabilityIndicator {
  capability: Capability;
  label: string;
  available: boolean;
}

export function resolveDeviceIdentityKey(device: LiveDevice): string {
  if (device.identityKey && device.identityKey.trim().length > 0) {
    return device.identityKey;
  }
  if (device.deviceId && device.deviceId.trim().length > 0) {
    return device.deviceId.trim();
  }
  const name = (device.deviceName ?? device.name).trim();
  const platform = device.platform?.trim() ?? "";
  return `${name}|${platform}`;
}

export function effectiveDeviceName(device: LiveDevice): string {
  const alias = device.localAlias?.trim();
  if (alias) {
    return alias;
  }
  const deviceName = device.deviceName?.trim();
  if (deviceName) {
    return deviceName;
  }
  return device.name;
}

export function sessionDeviceLabel(session: LogSessionSummary | null): string {
  if (!session) {
    return "Device not reported";
  }
  const alias = session.deviceAlias?.trim();
  if (alias) {
    return alias;
  }
  const deviceName = session.deviceName?.trim();
  return deviceName && deviceName.length > 0 ? deviceName : "Device not reported";
}

export function resolveDeviceConnectionState(
  device: LiveDevice,
  status: ServerStatus | null,
): DeviceConnectionState {
  if (device.status === "connected") {
    return "connected";
  }
  const connectingIdentity = status?.connecting?.identityKey;
  if (connectingIdentity && connectingIdentity === resolveDeviceIdentityKey(device)) {
    return "reconnecting";
  }
  return "disconnected";
}

export function capabilityIndicators(device: LiveDevice): CapabilityIndicator[] {
  const reported = new Set(device.capabilities);
  return ALL_CAPABILITIES.map((capability) => ({
    capability,
    label: CAPABILITY_LABELS[capability] ?? capability,
    available: reported.has(capability),
  }));
}

export function sortedConnectedDevices(status: ServerStatus | null): LiveDevice[] {
  if (!status) {
    return [];
  }
  return status.devices
    .filter((device) => device.status === "connected")
    .slice()
    .sort((left, right) => right.connectedAtMs - left.connectedAtMs);
}

/**
 * Resolves the live device implied by an explicit selection (or the newest
 * connected device when no selection exists). An explicit selection for a
 * disconnected identity never falls through to an unrelated live device.
 */
export function resolveActiveLiveDevice(
  status: ServerStatus | null,
  selection: DeviceSelection | null,
): LiveDevice | null {
  const connected = sortedConnectedDevices(status);
  if (!selection) {
    return connected[0] ?? null;
  }
  if (selection.sessionId) {
    const bySession = connected.find((device) => device.sessionId === selection.sessionId);
    if (bySession) {
      return bySession;
    }
  }
  if (selection.historical) {
    return null;
  }
  if (selection.identityKey) {
    const byIdentity = connected.find(
      (device) => resolveDeviceIdentityKey(device) === selection.identityKey,
    );
    if (byIdentity) {
      return byIdentity;
    }
  }
  return null;
}

export function resolveSelectedDeviceRecord(
  status: ServerStatus | null,
  selection: DeviceSelection | null,
): LiveDevice | null {
  if (!status) {
    return null;
  }
  if (!selection) {
    return resolveActiveLiveDevice(status, null);
  }
  if (selection.sessionId) {
    const bySession = status.devices.find((device) => device.sessionId === selection.sessionId);
    if (bySession) {
      return bySession;
    }
  }
  if (selection.historical) {
    return null;
  }
  const matching = status.devices
    .filter((device) => resolveDeviceIdentityKey(device) === selection.identityKey)
    .slice()
    .sort((left, right) => right.connectedAtMs - left.connectedAtMs);
  return matching[0] ?? null;
}

export function resolveActiveStoredSession(
  sessions: readonly LogSessionSummary[],
  activeLiveDevice: LiveDevice | null,
  selection: DeviceSelection | null,
): LogSessionSummary | null {
  if (activeLiveDevice) {
    return sessions.find((session) => session.sessionId === activeLiveDevice.sessionId) ?? null;
  }
  if (selection?.sessionId) {
    const exact = sessions.find((session) => session.sessionId === selection.sessionId);
    if (exact) {
      return exact;
    }
  }
  if (selection?.identityKey) {
    const byIdentity = sessions.find((session) => session.identityKey === selection.identityKey);
    if (byIdentity) {
      return byIdentity;
    }
  }
  return null;
}

export function formatConnectionState(state: DeviceConnectionState): string {
  switch (state) {
    case "connected":
      return "Connected";
    case "reconnecting":
      return "Reconnecting";
    case "disconnected":
      return "Disconnected";
  }
}
