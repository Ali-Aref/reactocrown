import { usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { StatusDot, type StatusDotTone } from "@/components/StatusDot";
import { useConnectionStore } from "@/features/connection/connection-store";
import { useActiveDeviceStore } from "@/features/devices/active-device-store";
import { effectiveDeviceName, resolveActiveLiveDevice } from "@/features/devices/device-context";
import { useLogsSelectionStore } from "@/features/logs/logs-selection-store";
import { DEMO_LOGS, DEMO_REQUESTS } from "@/features/demo/demo-data";
import { cn } from "@/lib/utils";

function StatusSeparator({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("h-[11px] w-px shrink-0 bg-border", className)} />;
}

export function StatusBar() {
  const port = usePreferencesStore((state) => state.preferences.port);
  const route = useRouteStore((state) => state.route);
  const mode = useConnectionStore((state) => state.mode);
  const status = useConnectionStore((state) => state.status);
  const selection = useActiveDeviceStore((state) => state.selection);
  const logsContext = useLogsSelectionStore((state) => state.context);
  const fixtureEvents = DEMO_LOGS.length + DEMO_REQUESTS.length;

  let dotTone: StatusDotTone = "warning";
  let serverLabel = "Server starting";
  let effectivePort = port;
  if (mode === "preview") {
    dotTone = "muted";
    serverLabel = "Desktop app required";
  } else if (mode === "error") {
    dotTone = "error";
    serverLabel = "Bridge unavailable";
  } else if (!status || mode === "idle" || mode === "initializing") {
    dotTone = "warning";
    serverLabel = "Server starting";
  } else {
    effectivePort = status.port;
    if (status.state === "running") {
      dotTone = "success";
      serverLabel = "Server running";
    } else if (status.state === "port_in_use") {
      dotTone = "error";
      serverLabel = `Port ${status.port} in use`;
    } else if (status.state === "stopped") {
      dotTone = "muted";
      serverLabel = "Server stopped";
    } else {
      dotTone = "error";
      serverLabel = "Server error";
    }
  }

  const activeDevice = resolveActiveLiveDevice(status, selection);
  const liveCount = status?.connectedDevices ?? 0;
  const isDesktopStatus = mode === "desktop" && status !== null;
  const storedContext =
    logsContext && !logsContext.isDemo && !logsContext.isLive ? logsContext : null;
  const sessionLabel = activeDevice
    ? `${activeDevice.appName ?? effectiveDeviceName(activeDevice)}${activeDevice.appVersion ? ` ${activeDevice.appVersion}` : ""} — live`
    : storedContext
      ? `${storedContext.appName ?? "Stored session"}${
          storedContext.appVersion ? ` ${storedContext.appVersion}` : ""
        } — historical · read-only`
      : route === "welcome"
        ? "None"
        : "Demo fixture";
  const captureLabel = activeDevice
    ? "Persisted locally"
    : storedContext
      ? "Read-only history"
      : "unavailable";
  const networkRoute = route === "network-requests";
  const eventLabel =
    activeDevice && status
      ? `${status.totalEvents} live events`
      : storedContext
        ? `${networkRoute ? storedContext.networkCount : storedContext.logCount} stored ${
            networkRoute ? "requests" : "logs"
          }`
        : `${fixtureEvents} fixture events`;

  return (
    <footer
      aria-label="Status bar"
      className="flex h-[26px] shrink-0 select-none items-center gap-3 overflow-hidden border-t border-border bg-sidebar px-3 font-mono text-[11px] leading-4 text-muted"
    >
      <div className="flex shrink-0 items-center gap-1.5">
        <StatusDot tone={dotTone} />
        <span className="text-secondary">{serverLabel}</span>
      </div>
      <StatusSeparator />
      <div className="shrink-0">Port {effectivePort}</div>
      <StatusSeparator />
      <div className="hidden shrink-0 sm:block">
        {liveCount} live device{liveCount === 1 ? "" : "s"}
      </div>
      <StatusSeparator className="hidden sm:block" />
      <div className="hidden min-w-0 truncate md:block">Session: {sessionLabel}</div>
      <div className="min-w-0 flex-1" />
      <div className="hidden shrink-0 lg:block">Capture: {captureLabel}</div>
      <StatusSeparator className="hidden lg:block" />
      <div className="hidden shrink-0 xl:block">{eventLabel}</div>
      <StatusSeparator className="hidden xl:block" />
      <div className="shrink-0">v{__APP_VERSION__}</div>
      {isDesktopStatus && status?.state === "port_in_use" ? (
        <span className="hidden shrink-0 text-error 2xl:inline">· pick another port</span>
      ) : null}
    </footer>
  );
}
