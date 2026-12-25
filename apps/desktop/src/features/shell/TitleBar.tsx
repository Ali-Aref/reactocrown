import { Lock, Search } from "lucide-react";
import { usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { Kbd } from "@/components/ui/kbd";
import { Logo } from "@/components/Logo";
import { StatusDot, type StatusDotTone } from "@/components/StatusDot";
import { useConnectionStore } from "@/features/connection/connection-store";
import { useActiveDeviceStore } from "@/features/devices/active-device-store";
import {
  effectiveDeviceName,
  resolveActiveLiveDevice,
  resolveDeviceIdentityKey,
  resolveSelectedDeviceRecord,
} from "@/features/devices/device-context";
import { useLogsSelectionStore } from "@/features/logs/logs-selection-store";
import { WindowControls } from "@/features/shell/WindowControls";
import { useWindowControls } from "@/features/shell/use-window-controls";
import { modShortcut } from "@/lib/platform";

export function TitleBar({ onOpenPalette }: { onOpenPalette: () => void }) {
  const paletteShortcut = usePreferencesStore((state) => state.preferences.shortcutPalette);
  const route = useRouteStore((state) => state.route);
  const connectionMode = useConnectionStore((state) => state.mode);
  const serverStatus = useConnectionStore((state) => state.status);
  const { isTauri, toggleMaximize } = useWindowControls();
  const isWelcome = route === "welcome";
  const selection = useActiveDeviceStore((state) => state.selection);
  const activeDevice = resolveActiveLiveDevice(serverStatus, selection);
  const selectedRecord = resolveSelectedDeviceRecord(serverStatus, selection);
  const logsContext = useLogsSelectionStore((state) => state.context);
  const showLogsContext =
    (route === "logs" || route === "network-requests") && logsContext !== null;

  let workspaceLabel = activeDevice ? "Live session" : "Demo workspace";
  let contextLabel = activeDevice
    ? `${activeDevice.appName ?? effectiveDeviceName(activeDevice)} · ${effectiveDeviceName(activeDevice)}`
    : selectedRecord
      ? `${selectedRecord.appName ?? effectiveDeviceName(selectedRecord)} · ${effectiveDeviceName(selectedRecord)} (disconnected)`
      : "Demo fixture (fictional)";
  if (showLogsContext && logsContext) {
    workspaceLabel = logsContext.isDemo
      ? "Demo workspace"
      : logsContext.isLive
        ? "Live session"
        : "Stored session";
    contextLabel = logsContext.isDemo
      ? "Demo fixture (fictional)"
      : `${logsContext.appName ?? "App not reported"}${
          logsContext.appVersion ? ` ${logsContext.appVersion}` : ""
        } · ${logsContext.deviceName ?? "Device not reported"}${
          logsContext.isLive ? "" : " · historical (read-only)"
        }`;
  }

  let connectionTone: StatusDotTone = "warning";
  let connectionLabel = "Server starting";
  let connectionTitle = "Binding the embedded loopback server.";
  if (connectionMode === "preview") {
    connectionTone = "muted";
    connectionLabel = "Preview · no server";
    connectionTitle = "Browser preview never binds the local server.";
  } else if (connectionMode === "error") {
    connectionTone = "error";
    connectionLabel = "Bridge unavailable";
    connectionTitle = "The desktop IPC bridge is unavailable.";
  } else if (serverStatus?.state === "running") {
    const connectingIdentity = serverStatus.connecting?.identityKey ?? null;
    const reconnectingDevice = connectingIdentity
      ? (serverStatus.devices.find(
          (device) =>
            device.status === "disconnected" &&
            resolveDeviceIdentityKey(device) === connectingIdentity,
        ) ?? null)
      : null;
    if (reconnectingDevice) {
      connectionTone = "warning";
      connectionLabel = `Reconnecting ${effectiveDeviceName(reconnectingDevice)}`;
      connectionTitle =
        "The client is completing a new authenticated handshake; a reconnect creates a new session.";
    } else if (serverStatus.connecting) {
      connectionTone = "warning";
      connectionLabel = `Connecting ${serverStatus.connecting.clientName}`;
      connectionTitle = "A client is completing the authenticated handshake.";
    } else if (activeDevice) {
      connectionTone = "success";
      connectionLabel =
        serverStatus.connectedDevices === 1
          ? `${effectiveDeviceName(activeDevice)} connected`
          : `${serverStatus.connectedDevices} devices connected`;
      connectionTitle = activeDevice.appName
        ? `${activeDevice.appName} · ${activeDevice.platform ?? "platform not reported"}`
        : effectiveDeviceName(activeDevice);
    } else if (selectedRecord) {
      connectionTone = "muted";
      connectionLabel = "Device disconnected";
      connectionTitle =
        "The selected device is disconnected. Reconnect it or clear the active context.";
    } else {
      connectionTone = "warning";
      connectionLabel = "Waiting for device";
      connectionTitle = `Loopback server running on ${serverStatus.address}.`;
    }
  } else if (serverStatus?.state === "port_in_use") {
    connectionTone = "error";
    connectionLabel = `Port ${serverStatus.port} in use`;
    connectionTitle = serverStatus.error ?? "Another process is listening on this port.";
  } else if (serverStatus?.state === "stopped") {
    connectionTone = "muted";
    connectionLabel = "Server stopped";
    connectionTitle = "The local server is stopped.";
  } else if (serverStatus?.state === "error") {
    connectionTone = "error";
    connectionLabel = "Server error";
    connectionTitle = serverStatus.error ?? "The local server could not start.";
  }

  const handleDoubleClick = (event: React.MouseEvent<HTMLElement>) => {
    if (!isTauri) {
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest("button, a, input")) {
      return;
    }
    void toggleMaximize();
  };

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={handleDoubleClick}
      className="relative flex h-[40px] shrink-0 select-none items-center gap-[10px] border-b border-border bg-sidebar pl-3 pr-2"
    >
      {isWelcome ? (
        <>
          <div
            data-tauri-drag-region
            className="pointer-events-none flex min-w-0 flex-1 items-center gap-[10px]"
          >
            <Logo size="sm" />
            <span className="ml-1 inline-flex h-[18px] shrink-0 items-center rounded-[3px] bg-surface-elevated px-1.5 font-mono text-[10px] font-medium uppercase leading-4 tracking-[0.05em] text-muted">
              First run
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 text-[11px] leading-4 text-muted">
            <Lock aria-hidden="true" className="size-3" />
            <span>Local-first · no account required</span>
          </div>
        </>
      ) : (
        <>
          <div data-tauri-drag-region className="pointer-events-none flex shrink-0 items-center">
            <Logo size="sm" />
          </div>
          <div
            data-tauri-drag-region
            aria-hidden="true"
            className="pointer-events-none h-4 w-px shrink-0 bg-border"
          />
          <div
            data-tauri-drag-region
            className="pointer-events-none flex min-w-0 flex-1 items-center gap-1.5"
          >
            <span className="truncate text-[13px] font-medium leading-5 text-secondary">
              {workspaceLabel}
            </span>
            <span className="hidden text-[13px] leading-5 text-muted xl:inline">/</span>
            <span className="hidden truncate text-[13px] leading-5 text-muted xl:inline">
              {contextLabel}
            </span>
          </div>
          <div
            role="status"
            aria-label={`Connection: ${connectionLabel}`}
            title={connectionTitle}
            className="ml-2 flex shrink-0 items-center gap-1.5"
          >
            <StatusDot tone={connectionTone} />
            <span className="hidden text-[12px] leading-4 text-secondary sm:inline">
              {connectionLabel}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label={`Open command palette (${modShortcut(paletteShortcut)})`}
            aria-keyshortcuts={`Control+${paletteShortcut.toUpperCase()} Meta+${paletteShortcut.toUpperCase()}`}
            className="flex h-[26px] w-[232px] shrink-0 items-center gap-2 rounded-[4px] border border-border bg-surface px-2 text-left text-[12px] leading-4 text-muted transition-colors duration-150 hover:border-border-strong hover:text-secondary"
          >
            <Search aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">Search or jump to…</span>
            <Kbd className="shrink-0">{modShortcut(paletteShortcut)}</Kbd>
          </button>
        </>
      )}
      <WindowControls />
    </header>
  );
}
