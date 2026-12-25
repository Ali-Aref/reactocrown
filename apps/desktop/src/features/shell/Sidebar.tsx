import { ChevronDown, Monitor, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import type { MouseEvent } from "react";
import { NAV_GROUPS, routeHref, type RouteId } from "@/app/navigation";
import { usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { StatusDot, type StatusDotTone } from "@/components/StatusDot";
import { Tooltip } from "@/components/ui/tooltip";
import { useConnectionStore } from "@/features/connection/connection-store";
import { useActiveDeviceStore } from "@/features/devices/active-device-store";
import {
  effectiveDeviceName,
  formatConnectionState,
  resolveActiveLiveDevice,
  resolveDeviceConnectionState,
  resolveSelectedDeviceRecord,
} from "@/features/devices/device-context";
import { useLogsSelectionStore } from "@/features/logs/logs-selection-store";
import type { ServerStatus } from "@/features/connection/connection-types";
import { DEMO_LOGS, DEMO_REQUESTS } from "@/features/demo/demo-data";
import { modShortcut } from "@/lib/platform";
import { cn } from "@/lib/utils";

const NAV_COUNTS: Partial<Record<RouteId, number>> = {
  logs: DEMO_LOGS.length,
  "network-requests": DEMO_REQUESTS.length,
};

interface ServerStatusView {
  tone: StatusDotTone;
  label: string;
  detail: string;
  tooltip: string;
}

function serverStatusView(
  mode: ReturnType<typeof useConnectionStore.getState>["mode"],
  status: ServerStatus | null,
  preferredPort: number,
): ServerStatusView {
  if (mode === "preview") {
    return {
      tone: "muted",
      label: "Desktop app required",
      detail: `Port ${preferredPort} · browser preview`,
      tooltip: `Server: desktop app required · Port ${preferredPort}`,
    };
  }
  if (mode === "error") {
    return {
      tone: "error",
      label: "Bridge unavailable",
      detail: `Port ${preferredPort} · no listener`,
      tooltip: `Server bridge unavailable · Port ${preferredPort}`,
    };
  }
  if (!status || mode === "idle" || mode === "initializing") {
    return {
      tone: "warning",
      label: "Server starting",
      detail: `Port ${preferredPort} · binding loopback`,
      tooltip: `Server starting · Port ${preferredPort}`,
    };
  }
  switch (status.state) {
    case "running":
      return {
        tone: "success",
        label: "Server running",
        detail: `Port ${status.port} · ${status.connectedDevices} live device${status.connectedDevices === 1 ? "" : "s"}`,
        tooltip: `Server running · Port ${status.port} · ${status.connectedDevices} live`,
      };
    case "port_in_use":
      return {
        tone: "error",
        label: "Port in use",
        detail: `Port ${status.port} · pick another port`,
        tooltip: `Port ${status.port} in use`,
      };
    case "stopped":
      return {
        tone: "muted",
        label: "Server stopped",
        detail: `Port ${status.port} · 0 live devices`,
        tooltip: `Server stopped · Port ${status.port}`,
      };
    case "error":
      return {
        tone: "error",
        label: "Server error",
        detail: `Port ${status.port} · check connection`,
        tooltip: `Server error · Port ${status.port}`,
      };
  }
}

function ServerStatusBlock({ view }: { view: ServerStatusView }) {
  const labelColor =
    view.tone === "success"
      ? "text-success"
      : view.tone === "error"
        ? "text-error"
        : view.tone === "warning"
          ? "text-warning"
          : "text-secondary";
  return (
    <div className="flex shrink-0 flex-col gap-1 border-t border-border px-3 py-3">
      <div className="flex items-center gap-1.5">
        <StatusDot tone={view.tone} />
        <span className={cn("font-mono text-[11px] leading-4", labelColor)}>{view.label}</span>
      </div>
      <span className="font-mono text-[11px] leading-4 text-muted">{view.detail}</span>
    </div>
  );
}

export function Sidebar({ onOpenDevices }: { onOpenDevices: () => void }) {
  const collapsed = usePreferencesStore((state) => state.preferences.sidebarCollapsed);
  const sidebarShortcut = usePreferencesStore((state) => state.preferences.shortcutSidebar);
  const port = usePreferencesStore((state) => state.preferences.port);
  const updatePreferences = usePreferencesStore((state) => state.update);
  const activeRoute = useRouteStore((state) => state.route);
  const navigate = useRouteStore((state) => state.navigate);
  const connectionMode = useConnectionStore((state) => state.mode);
  const serverStatus = useConnectionStore((state) => state.status);
  const serverView = serverStatusView(connectionMode, serverStatus, port);
  const selection = useActiveDeviceStore((state) => state.selection);
  const activeDevice = resolveActiveLiveDevice(serverStatus, selection);
  const selectedRecord = resolveSelectedDeviceRecord(serverStatus, selection);
  const logsContext = useLogsSelectionStore((state) => state.context);
  const storedContext = logsContext && !logsContext.isDemo ? logsContext : null;
  const workspaceLabel = activeDevice
    ? "Live connection"
    : storedContext
      ? storedContext.isLive
        ? "Live connection"
        : "Stored session"
      : selectedRecord
        ? "Disconnected device"
        : "Demo workspace";
  const deviceTitle = activeDevice
    ? effectiveDeviceName(activeDevice)
    : storedContext
      ? (storedContext.appName ?? "Stored session")
      : selectedRecord
        ? effectiveDeviceName(selectedRecord)
        : "Demo device";
  const deviceSubtitle = activeDevice
    ? `${activeDevice.appName ?? "App not reported"} · ${activeDevice.platform ?? "Device"}`
    : storedContext
      ? `${storedContext.deviceName ?? "Device not reported"} · ${
          storedContext.platform ?? "platform not reported"
        }${storedContext.isLive ? "" : " · read-only"}`
      : selectedRecord
        ? `${selectedRecord.appName ?? "App not reported"} · ${formatConnectionState(
            resolveDeviceConnectionState(selectedRecord, serverStatus),
          )}`
        : "Ledger Lantern (Demo) · Android";
  const deviceTooltip = activeDevice
    ? `Devices & connection · ${effectiveDeviceName(activeDevice)} (live)`
    : storedContext
      ? `Stored log session · ${storedContext.sessionId}`
      : "Devices & connection · Demo fixture";
  const logsCount = logsContext?.logCount ?? DEMO_LOGS.length;
  const networkCount = logsContext?.networkCount ?? DEMO_REQUESTS.length;

  const handleNavClick = (event: MouseEvent<HTMLAnchorElement>, routeId: RouteId) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    navigate(routeId);
  };

  if (collapsed) {
    return (
      <aside
        aria-label="Primary navigation"
        className="flex h-full min-h-0 w-[52px] shrink-0 flex-col items-center border-r border-border bg-sidebar px-2 py-2"
      >
        <Tooltip side="right" content={deviceTooltip}>
          <button
            type="button"
            onClick={onOpenDevices}
            aria-label="Open devices and connection"
            className="flex size-8 items-center justify-center rounded-[4px] border border-border bg-surface text-primary transition-colors duration-150 hover:bg-surface-elevated"
          >
            <Monitor aria-hidden="true" className="size-4" />
          </button>
        </Tooltip>
        <div className="my-2 h-px w-6 bg-border" />
        <nav
          aria-label="Sections"
          className="flex min-h-0 flex-1 flex-col items-center gap-0.5 overflow-y-auto"
        >
          {NAV_GROUPS.map((group, groupIndex) => (
            <div
              key={group.label}
              role="group"
              aria-label={group.label}
              className={cn("flex flex-col items-center gap-0.5", groupIndex > 0 && "mt-2")}
            >
              {group.routes.map((route) => {
                const Icon = route.icon;
                const isActive = route.id === activeRoute;
                const shortcut = route.shortcut ? modShortcut(route.shortcut) : undefined;
                return (
                  <Tooltip
                    key={route.id}
                    side="right"
                    content={shortcut ? `${route.label} · ${shortcut}` : route.label}
                  >
                    <a
                      href={routeHref(route.id)}
                      onClick={(event) => handleNavClick(event, route.id)}
                      aria-label={route.label}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "relative flex size-8 items-center justify-center rounded-[4px] transition-colors duration-150",
                        isActive
                          ? "bg-surface-selected text-primary"
                          : "text-muted hover:bg-surface-hover hover:text-secondary",
                      )}
                    >
                      <Icon aria-hidden="true" strokeWidth={1.75} className="size-4" />
                    </a>
                  </Tooltip>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="mt-auto flex shrink-0 flex-col items-center gap-1 pt-2">
          <Tooltip side="right" content={serverView.tooltip}>
            <span
              role="status"
              tabIndex={0}
              aria-label={serverView.tooltip}
              className="flex size-8 items-center justify-center rounded-[4px] text-muted outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            >
              <StatusDot tone={serverView.tone} />
            </span>
          </Tooltip>
          <Tooltip side="right" content={`Expand sidebar · ${modShortcut(sidebarShortcut)}`}>
            <button
              type="button"
              onClick={() => updatePreferences({ sidebarCollapsed: false })}
              aria-label="Expand sidebar"
              className="flex size-8 items-center justify-center rounded-[4px] text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-foreground"
            >
              <PanelLeftOpen aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Primary navigation"
      className="flex h-full min-h-0 w-[216px] shrink-0 flex-col border-r border-border bg-sidebar"
    >
      <div className="flex shrink-0 flex-col gap-2 border-b border-border p-3">
        <div className="flex h-[18px] items-center justify-between">
          <span className="px-0.5 font-sans text-[10px] font-medium uppercase leading-[14px] tracking-[0.07em] text-muted">
            {workspaceLabel}
          </span>
          <Tooltip side="right" content={`Collapse sidebar · ${modShortcut(sidebarShortcut)}`}>
            <button
              type="button"
              onClick={() => updatePreferences({ sidebarCollapsed: true })}
              aria-label="Collapse sidebar"
              className="inline-flex size-6 items-center justify-center rounded-[4px] text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-foreground"
            >
              <PanelLeftClose aria-hidden="true" className="size-3.5" />
            </button>
          </Tooltip>
        </div>
        <button
          type="button"
          onClick={onOpenDevices}
          aria-label="Open devices and connection"
          title={
            activeDevice
              ? `Active live device · ${effectiveDeviceName(activeDevice)}`
              : "Demo fixture device · fictional data"
          }
          className="flex h-[46px] w-full items-center gap-2 rounded-[4px] border border-border bg-surface px-2 text-left transition-colors duration-150 hover:border-border-strong hover:bg-surface-elevated"
        >
          <span className="grid size-[26px] shrink-0 place-items-center rounded-[4px] bg-primary-muted text-primary">
            <Monitor aria-hidden="true" className="size-[15px]" strokeWidth={1.75} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold leading-5 text-foreground">
              {deviceTitle}
            </span>
            <span className="block truncate text-[11px] leading-4 text-muted">
              {deviceSubtitle}
            </span>
          </span>
          <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
        </button>
      </div>

      <nav
        aria-label="Sections"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pb-2 pt-3"
      >
        {NAV_GROUPS.map((group) => (
          <div
            key={group.label}
            role="group"
            aria-label={group.label}
            className="flex flex-col gap-0.5"
          >
            <div className="px-[5px] pb-1.5 font-sans text-[10px] font-medium uppercase leading-[14px] tracking-[0.07em] text-muted">
              {group.label}
            </div>
            {group.routes.map((route) => {
              const Icon = route.icon;
              const isActive = route.id === activeRoute;
              const count =
                route.id === "logs"
                  ? logsCount
                  : route.id === "network-requests"
                    ? networkCount
                    : NAV_COUNTS[route.id];
              return (
                <a
                  key={route.id}
                  href={routeHref(route.id)}
                  onClick={(event) => handleNavClick(event, route.id)}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "group relative flex h-[30px] items-center gap-2 rounded-[3px] pl-[14px] pr-2 text-[13px] font-medium leading-5 transition-colors duration-150",
                    isActive
                      ? "bg-surface-selected text-foreground"
                      : "text-secondary hover:bg-surface-hover hover:text-foreground",
                  )}
                >
                  {isActive ? (
                    <span
                      aria-hidden="true"
                      className="absolute left-1 top-1/2 h-[14px] w-[2px] -translate-y-1/2 rounded-full bg-primary"
                    />
                  ) : null}
                  <Icon
                    aria-hidden="true"
                    strokeWidth={1.75}
                    className={cn(
                      "size-4 shrink-0",
                      isActive ? "text-primary" : "text-muted group-hover:text-secondary",
                    )}
                  />
                  <span className="truncate">{route.label}</span>
                  {count !== undefined ? (
                    <span
                      className={cn(
                        "ml-auto font-mono text-[10px] leading-[14px]",
                        isActive ? "text-secondary" : "text-muted",
                      )}
                    >
                      {count}
                    </span>
                  ) : null}
                </a>
              );
            })}
          </div>
        ))}
      </nav>

      <ServerStatusBlock view={serverView} />
    </aside>
  );
}
