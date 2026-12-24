import type { Capability } from "@reactocrown/protocol";
import type { LiveDevice, ServerStatus } from "@/features/connection/connection-types";
import { formatClockTime } from "@/lib/format";

export const CAPABILITY_LABELS: Record<Capability, string> = {
  logs: "logs",
  network: "network",
  state: "state",
  storage: "storage",
  queries: "query",
  navigation: "navigation",
  commands: "commands",
};

export function formatCapabilities(capabilities: readonly Capability[]): string {
  if (capabilities.length === 0) {
    return "none reported";
  }
  return capabilities.map((capability) => CAPABILITY_LABELS[capability] ?? capability).join(", ");
}

export function formatClockFromMs(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return "—";
  }
  return formatClockTime(new Date(timestampMs).toISOString());
}

export function formatUptime(startedAtMs: number | null, nowMs: number): string {
  if (startedAtMs === null) {
    return "0m 00s";
  }
  const totalSeconds = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  }
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

export function deviceSummary(device: LiveDevice): string {
  const parts: string[] = [];
  parts.push(
    device.appName
      ? `${device.appName}${device.appVersion ? ` ${device.appVersion}` : ""}`
      : "App not reported",
  );
  parts.push(device.platform ?? "platform not reported");
  if (device.osVersion) {
    parts.push(`OS ${device.osVersion}`);
  }
  parts.push(`client ${device.clientVersion}`);
  return parts.join(" · ");
}

export function devicePlatformLine(device: LiveDevice): string {
  const platform = device.platform ?? "platform not reported";
  const os = device.osVersion ? ` ${device.osVersion}` : "";
  return `${platform}${os}`;
}

export function serverStateLabel(status: ServerStatus | null): string {
  if (!status) {
    return "Server unavailable";
  }
  switch (status.state) {
    case "running":
      return "Running";
    case "stopped":
      return "Stopped";
    case "port_in_use":
      return "Port in use";
    case "error":
      return "Server error";
  }
}

export function connectedDeviceCount(status: ServerStatus | null): number {
  return status?.connectedDevices ?? 0;
}

export function formatPairingExpiry(
  expiresAtMs: number,
  nowMs: number = Date.now(),
): { expired: boolean; label: string } {
  const remaining = expiresAtMs - nowMs;
  if (remaining <= 0) {
    return { expired: true, label: "Expired" };
  }
  if (remaining < 60_000) {
    return { expired: false, label: "Expires in <1m" };
  }
  const minutes = Math.ceil(remaining / 60_000);
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return { expired: false, label: `Expires in ${hours}h ${rest}m` };
  }
  return { expired: false, label: `Expires in ${minutes}m` };
}
