import {
  ArrowRight,
  Check,
  LoaderCircle,
  Monitor,
  PlugZap,
  RefreshCw,
  ServerOff,
  TriangleAlert,
  Unplug,
} from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { pushToast } from "@/app/toast-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LevelBadge } from "@/components/TechnicalBadges";
import { useConnectionStore } from "@/features/connection/connection-store";
import type { LiveDevice, ServerStatus } from "@/features/connection/connection-types";
import { useActiveDeviceStore } from "@/features/devices/active-device-store";
import {
  effectiveDeviceName,
  resolveActiveLiveDevice,
  resolveDeviceIdentityKey,
} from "@/features/devices/device-context";
import {
  deviceSummary,
  formatCapabilities,
  formatClockFromMs,
  formatUptime,
} from "@/features/connection/connection-view";
import { parsePortInput } from "@/lib/preferences-schema";
import { cn } from "@/lib/utils";

type StatusTone = "primary" | "success" | "warning" | "error" | "info" | "neutral";

const TONE_CLASS: Record<StatusTone, string> = {
  primary: "tint-primary text-primary",
  success: "tint-success text-success",
  warning: "tint-warning text-warning",
  error: "tint-error text-error",
  info: "tint-info text-info",
  neutral: "tint-muted text-secondary",
};

const ICON_WRAP_CLASS: Record<StatusTone, string> = {
  primary: "tint-primary text-primary",
  success: "tint-success text-success",
  warning: "tint-warning text-warning",
  error: "tint-error text-error",
  info: "tint-info text-info",
  neutral: "border-border bg-surface-elevated text-muted",
};

function StatusBadge({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-[17px] shrink-0 items-center rounded-[3px] border px-1.5 font-mono text-[9px] font-medium uppercase leading-none tracking-[0.04em]",
        TONE_CLASS[tone],
      )}
    >
      {children}
    </span>
  );
}

function StatusCardShell({
  tone,
  icon,
  title,
  badge,
  children,
}: {
  tone: StatusTone;
  icon: ReactNode;
  title: string;
  badge: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label="Connection status"
      className="flex flex-col gap-2 rounded-[5px] border border-border bg-surface p-3"
    >
      <div className="flex items-start gap-2.5">
        <span
          aria-hidden="true"
          className={cn(
            "flex size-[34px] shrink-0 items-center justify-center rounded-full border",
            ICON_WRAP_CLASS[tone],
          )}
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-display text-[15px] font-medium leading-[22px] text-foreground">
            {title}
          </div>
          {badge}
        </div>
      </div>
      {children}
    </section>
  );
}

function LiveLogRows({
  logs,
}: {
  logs: ReturnType<typeof useConnectionStore.getState>["liveLogs"];
}) {
  const navigate = useRouteStore((state) => state.navigate);
  const recent = logs.slice(-4);
  if (recent.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1 rounded-[4px] border border-border bg-background p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[9px] font-medium uppercase leading-[14px] tracking-[0.05em] text-muted">
          Recent live events · persisted to local SQLite
        </span>
        <span className="font-mono text-[9px] leading-[14px] text-muted">{logs.length} kept</span>
      </div>
      <ul aria-label="Live log preview" className="flex flex-col gap-1">
        {recent.map((log) => (
          <li
            key={`${log.sessionId}-${log.id}`}
            className="flex items-start gap-1.5 font-mono text-[10px] leading-[15px]"
          >
            <span className="shrink-0 text-muted">{formatClockFromMs(log.timestamp)}</span>
            <LevelBadge level={log.level} className="mt-[1px] shrink-0 text-[10px]" />
            <span className="min-w-0 flex-1 truncate text-foreground" title={log.message}>
              {log.source ? <span className="text-muted">{log.source}: </span> : null}
              {log.message}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="truncate text-[10px] leading-[14px] text-muted">
          {logs[logs.length - 1]?.deviceName ?? "Device"} · open Logs for filtered history, detail
          and export
        </span>
        <Button
          variant="ghost"
          size="xs"
          className="h-6 px-1 text-[11px]"
          onClick={() => navigate("logs")}
        >
          Open Logs
          <ArrowRight aria-hidden="true" className="size-3" />
        </Button>
      </div>
    </div>
  );
}

function ConnectedBody({
  devices,
  activeDevice,
  liveLogs,
}: {
  devices: LiveDevice[];
  activeDevice: LiveDevice;
  liveLogs: ReturnType<typeof useConnectionStore.getState>["liveLogs"];
}) {
  const capabilities = Array.from(new Set(activeDevice.capabilities));
  return (
    <>
      <div className="-mt-1 pl-[44px] font-mono text-[11px] leading-4 text-muted">
        {deviceSummary(activeDevice)}
      </div>
      <p className="pl-[44px] text-[11px] leading-4 text-muted">
        Capabilities reported: {formatCapabilities(capabilities)}
        {devices.length > 1
          ? ` · ${devices.length - 1} more device${devices.length > 2 ? "s" : ""} connected · switch active device in Devices & connection`
          : ""}
      </p>
      <LiveLogRows logs={liveLogs} />
    </>
  );
}

function PortConflictBody({ status }: { status: ServerStatus }) {
  const updatePreferences = usePreferencesStore((state) => state.update);
  const restartServer = useConnectionStore((state) => state.restartServer);
  const initial = status.suggestedPort ?? (status.port < 65535 ? status.port + 1 : status.port);
  const [draft, setDraft] = useState(String(initial));
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parsePortInput(draft);
    if (parsed === null) {
      setError("Enter a whole port number between 1024 and 65535.");
      return;
    }
    setError(null);
    updatePreferences({ port: parsed });
    void restartServer(parsed);
    pushToast({
      title: `Listening port saved as ${parsed}`,
      description: `Restarting the embedded loopback server on port ${parsed}.`,
      variant: "info",
    });
  };

  return (
    <>
      <p className="pl-[44px] text-[11px] leading-4 text-secondary">
        {status.error ?? "Another process is listening on this port."}
      </p>
      <p className="pl-[44px] text-[11px] leading-4 text-muted">
        Pick a different port to start the local server.
      </p>
      <form
        onSubmit={handleSubmit}
        noValidate
        className="flex flex-wrap items-center gap-1.5 pl-[44px]"
      >
        <label htmlFor="port-conflict-input" className="sr-only">
          New listening port
        </label>
        <Input
          id="port-conflict-input"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (error) {
              setError(null);
            }
          }}
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          className="h-[30px] w-[88px] font-mono text-[12px]"
        />
        <Button type="submit" variant="primary" size="sm" className="h-[30px]">
          Use port {draft.trim() || "—"}
        </Button>
      </form>
      {error ? (
        <p role="alert" className="pl-[44px] text-[11px] leading-4 text-error">
          {error}
        </p>
      ) : null}
    </>
  );
}

export function ConnectionStatusCard() {
  const mode = useConnectionStore((state) => state.mode);
  const status = useConnectionStore((state) => state.status);
  const bridgeError = useConnectionStore((state) => state.bridgeError);
  const liveLogs = useConnectionStore((state) => state.liveLogs);
  const activeSelection = useActiveDeviceStore((state) => state.selection);
  const restartServer = useConnectionStore((state) => state.restartServer);
  const navigate = useRouteStore((state) => state.navigate);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const handle = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(handle);
  }, []);

  if (mode === "preview") {
    return (
      <StatusCardShell
        tone="neutral"
        icon={<PlugZap className="size-[17px]" strokeWidth={1.75} />}
        title="Desktop server required"
        badge={<StatusBadge tone="neutral">Browser preview</StatusBadge>}
      >
        <p className="pl-[44px] text-[11px] leading-4 text-muted">
          This browser preview cannot bind the loopback server. Run the Tauri desktop app to start
          the real server on port 9090, generate a pairing credential and accept SDK connections.
        </p>
        <div className="flex items-center gap-1.5 pl-[44px] font-mono text-[10px] leading-[14px] text-muted">
          <span aria-hidden="true" className="size-[5px] shrink-0 rounded-full bg-muted" />
          <span>No socket bound in browser preview</span>
        </div>
      </StatusCardShell>
    );
  }

  if (mode === "error") {
    return (
      <StatusCardShell
        tone="error"
        icon={<TriangleAlert className="size-[17px]" strokeWidth={1.75} />}
        title="Connection bridge unavailable"
        badge={<StatusBadge tone="error">Failed</StatusBadge>}
      >
        <p className="pl-[44px] text-[11px] leading-4 text-secondary">
          {bridgeError ?? "The desktop IPC bridge did not respond."}
        </p>
        <p className="pl-[44px] text-[11px] leading-4 text-muted">
          Restart ReactoCrown. No ports are opened by the webview.
        </p>
      </StatusCardShell>
    );
  }

  if (!status || mode === "idle" || mode === "initializing") {
    return (
      <StatusCardShell
        tone="warning"
        icon={<LoaderCircle className="size-[17px] motion-safe:animate-spin" strokeWidth={1.75} />}
        title="Starting local server"
        badge={<StatusBadge tone="warning">Starting</StatusBadge>}
      >
        <p className="pl-[44px] text-[11px] leading-4 text-muted">
          Binding the loopback listener and preparing the pairing credential.
        </p>
      </StatusCardShell>
    );
  }

  if (status.state === "port_in_use") {
    return (
      <StatusCardShell
        tone="error"
        icon={<Unplug className="size-[17px]" strokeWidth={1.75} />}
        title={`Port ${status.port} is already in use`}
        badge={<StatusBadge tone="error">Port in use</StatusBadge>}
      >
        <PortConflictBody
          key={`${status.port}:${status.suggestedPort ?? "none"}`}
          status={status}
        />
      </StatusCardShell>
    );
  }

  if (status.state === "error" || status.state === "stopped") {
    return (
      <StatusCardShell
        tone={status.state === "error" ? "error" : "neutral"}
        icon={<ServerOff className="size-[17px]" strokeWidth={1.75} />}
        title={status.state === "error" ? "Local server error" : "Local server stopped"}
        badge={
          <StatusBadge tone={status.state === "error" ? "error" : "neutral"}>
            {status.state === "error" ? "Failed" : "Stopped"}
          </StatusBadge>
        }
      >
        <p className="pl-[44px] text-[11px] leading-4 text-secondary">
          {status.error ??
            "The embedded server is not listening. Devices cannot connect until it is started."}
        </p>
        <div className="pl-[44px]">
          <Button
            variant="secondary"
            size="sm"
            className="h-[28px]"
            onClick={() => void restartServer(status.port)}
          >
            Start server on port {status.port}
          </Button>
        </div>
      </StatusCardShell>
    );
  }

  const connectedDevices = status.devices.filter((device) => device.status === "connected");
  if (connectedDevices.length > 0) {
    const activeDevice = resolveActiveLiveDevice(status, activeSelection) ?? connectedDevices[0]!;
    return (
      <StatusCardShell
        tone="success"
        icon={<Monitor className="size-[17px]" strokeWidth={1.75} />}
        title={
          connectedDevices.length === 1
            ? `${effectiveDeviceName(activeDevice)} connected`
            : `${connectedDevices.length} devices connected`
        }
        badge={<StatusBadge tone="success">Connected</StatusBadge>}
      >
        <ConnectedBody devices={connectedDevices} activeDevice={activeDevice} liveLogs={liveLogs} />
      </StatusCardShell>
    );
  }

  if (status.connecting) {
    const reconnectingDevice = status.connecting.identityKey
      ? status.devices.find(
          (device) =>
            device.status === "disconnected" &&
            resolveDeviceIdentityKey(device) === status.connecting?.identityKey,
        )
      : undefined;
    return (
      <StatusCardShell
        tone="warning"
        icon={<LoaderCircle className="size-[17px] motion-safe:animate-spin" strokeWidth={1.75} />}
        title={
          reconnectingDevice
            ? `Reconnecting ${effectiveDeviceName(reconnectingDevice)}…`
            : `Connecting to ${status.connecting.clientName}…`
        }
        badge={
          <StatusBadge tone="warning">
            {reconnectingDevice ? "Reconnecting" : "Connecting"}
          </StatusBadge>
        }
      >
        <p className="pl-[44px] font-mono text-[11px] leading-4 text-muted">
          Handshake started at {formatClockFromMs(status.connecting.startedAtMs)}.
        </p>
        <p className="pl-[44px] text-[11px] leading-4 text-muted">
          Verifying the pairing credential and negotiating capabilities.
        </p>
      </StatusCardShell>
    );
  }

  if (status.lastFailure) {
    return (
      <StatusCardShell
        tone="error"
        icon={<TriangleAlert className="size-[17px]" strokeWidth={1.75} />}
        title="Connection failed"
        badge={<StatusBadge tone="error">Failed</StatusBadge>}
      >
        <p className="pl-[44px] font-mono text-[11px] leading-4 text-secondary">
          {status.lastFailure.message}
        </p>
        <p className="pl-[44px] text-[11px] leading-4 text-muted">
          Check the pairing credential and protocol version in the app, then reconnect. Rejected
          attempts are rate-limited.
        </p>
        <div className="pl-[44px] font-mono text-[10px] leading-[14px] text-muted">
          {status.handshakeFailures} failed · {status.handshakeAttempts} attempts this run
        </div>
      </StatusCardShell>
    );
  }

  return (
    <StatusCardShell
      tone="primary"
      icon={<RefreshCw className="size-[17px]" strokeWidth={1.75} />}
      title="Waiting for a connection"
      badge={<StatusBadge tone="primary">Waiting</StatusBadge>}
    >
      <p className="-mt-1 pl-[44px] font-mono text-[11px] leading-4 text-muted">
        {status.address} · 0 devices
      </p>
      <p className="pl-[44px] text-[11px] leading-4 text-muted">
        Start the app with the ReactoCrown SDK installed; it connects automatically and pairs with
        the credential above. No desktop confirmation is needed.
      </p>
      <div className="flex items-center gap-1.5 pl-[44px] font-mono text-[10px] leading-[14px] text-muted">
        <span aria-hidden="true" className="size-[5px] shrink-0 rounded-full bg-primary" />
        <span>
          {status.connectedDevices} devices · {status.handshakeAttempts} attempts · server up{" "}
          {formatUptime(status.startedAtMs, now)}
        </span>
      </div>
      {status.devices.some((device) => device.status === "disconnected") ? (
        <p className="pl-[44px] text-[10px] leading-[14px] text-muted">
          {status.devices.filter((device) => device.status === "disconnected").length} previously
          connected device session
          {status.devices.filter((device) => device.status === "disconnected").length === 1
            ? ""
            : "s"}{" "}
          · reconnect creates a new session
        </p>
      ) : null}
      <div className="pl-[44px]">
        <Button
          variant="ghost"
          size="xs"
          className="h-6 px-1 text-[11px]"
          onClick={() => navigate("logs")}
        >
          <Check aria-hidden="true" className="size-3" />
          Open Logs preview
        </Button>
      </div>
    </StatusCardShell>
  );
}
