import {
  Check,
  ChevronDown,
  ChevronRight,
  Monitor,
  Pencil,
  PlugZap,
  PowerOff,
  RefreshCw,
  Smartphone,
  Unplug,
  X,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { CopyButton } from "@/components/CopyButton";
import { DemoFixtureBadge } from "@/components/DemoFixtureBadge";
import { EmptyState } from "@/components/EmptyState";
import { FieldList } from "@/components/FieldList";
import { StatusDot, type StatusDotTone } from "@/components/StatusDot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PairingTokenBox } from "@/features/connection/PairingCredentialCard";
import { useConnectionStore } from "@/features/connection/connection-store";
import type { LiveDevice, ServerStatus } from "@/features/connection/connection-types";
import {
  deviceSummary,
  formatClockFromMs,
  formatUptime,
} from "@/features/connection/connection-view";
import { isDesktopBackend } from "@/features/connection/connection-ipc";
import { useNow } from "@/features/connection/use-now";
import { useActiveDeviceStore } from "@/features/devices/active-device-store";
import {
  capabilityIndicators,
  effectiveDeviceName,
  formatConnectionState,
  resolveActiveLiveDevice,
  resolveDeviceConnectionState,
  resolveDeviceIdentityKey,
  resolveSelectedDeviceRecord,
} from "@/features/devices/device-context";
import { websocketAddress } from "@/lib/preferences-schema";
import { cn } from "@/lib/utils";

function serverDialogState(
  mode: ReturnType<typeof useConnectionStore.getState>["mode"],
  status: ServerStatus | null,
  preferredPort: number,
): { tone: StatusDotTone; label: string; detail: string } {
  if (mode === "preview") {
    return {
      tone: "muted",
      label: "Local server runs in the desktop app",
      detail: `Browser preview · no listener on port ${preferredPort}`,
    };
  }
  if (mode === "error") {
    return { tone: "error", label: "Bridge unavailable", detail: "Restart ReactoCrown." };
  }
  if (!status || mode === "idle" || mode === "initializing") {
    return { tone: "warning", label: "Starting local server", detail: `Port ${preferredPort}` };
  }
  switch (status.state) {
    case "running":
      return {
        tone: "success",
        label: `Local server running · ${status.address}`,
        detail: `Loopback-only mode · port ${status.port} · protocol v${status.protocolVersion}`,
      };
    case "port_in_use":
      return {
        tone: "error",
        label: `Port ${status.port} is already in use`,
        detail: status.error ?? "Pick a different port in Connection setup.",
      };
    case "stopped":
      return { tone: "muted", label: "Local server stopped", detail: `Port ${status.port}` };
    case "error":
      return {
        tone: "error",
        label: "Local server error",
        detail: status.error ?? "The loopback listener could not start.",
      };
  }
}

function iconClass(state: ReturnType<typeof resolveDeviceConnectionState>): string {
  if (state === "connected") {
    return "grid size-8 shrink-0 place-items-center rounded-[4px] bg-primary-muted text-primary";
  }
  if (state === "reconnecting") {
    return "grid size-8 shrink-0 place-items-center rounded-[4px] tint-warning text-warning";
  }
  return "grid size-8 shrink-0 place-items-center rounded-[4px] border border-border bg-surface-elevated text-muted";
}

function capabilityTone(available: boolean): string {
  return available
    ? "h-[17px] px-1.5 font-mono text-[9px]"
    : "h-[17px] border-dashed px-1.5 font-mono text-[9px] opacity-50";
}

function DeviceRow({
  device,
  status,
  serverAddress,
  nowMs,
  isActive,
  onSwitch,
  onDisconnect,
  onRename,
}: {
  device: LiveDevice;
  status: ServerStatus | null;
  serverAddress: string;
  nowMs: number;
  isActive: boolean;
  onSwitch: (device: LiveDevice) => void;
  onDisconnect: (sessionId: string) => void;
  onRename: (identityKey: string, alias: string | null) => Promise<boolean>;
}) {
  const connectionState = resolveDeviceConnectionState(device, status);
  const connected = connectionState === "connected";
  const displayName = effectiveDeviceName(device);
  const identityKey = resolveDeviceIdentityKey(device);
  const indicators = capabilityIndicators(device);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [aliasDraft, setAliasDraft] = useState(device.localAlias ?? "");
  const [saving, setSaving] = useState(false);

  const handleSaveAlias = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (saving) {
      return;
    }
    setSaving(true);
    const trimmed = aliasDraft.trim();
    const saved = await onRename(identityKey, trimmed.length > 0 ? trimmed : null);
    setSaving(false);
    if (saved) {
      setEditing(false);
    }
  };

  return (
    <div
      data-device-session={device.sessionId}
      className={cn(
        "flex flex-col gap-2 border-t border-border px-3 py-3 first:border-t-0",
        isActive && "bg-surface-selected/45",
      )}
    >
      <div className="flex items-start gap-3">
        <span className={iconClass(connectionState)} aria-hidden="true">
          {connectionState === "reconnecting" ? (
            <RefreshCw className="size-[17px] motion-safe:animate-spin" strokeWidth={1.75} />
          ) : (
            <Smartphone className="size-[17px]" strokeWidth={1.75} />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-display text-[14px] font-semibold leading-5 text-foreground">
              {displayName}
            </span>
            {device.localAlias ? (
              <span className="font-mono text-[10px] leading-4 text-muted">({device.name})</span>
            ) : null}
            {isActive ? (
              <Badge tone="primary" className="h-[17px] font-mono text-[9px] uppercase">
                Active
              </Badge>
            ) : null}
            <Badge
              tone={
                connectionState === "connected"
                  ? "success"
                  : connectionState === "reconnecting"
                    ? "warning"
                    : "neutral"
              }
              className="h-[17px] font-mono text-[9px] uppercase"
            >
              {formatConnectionState(connectionState)}
            </Badge>
          </div>
          <div className="mt-0.5 text-[12px] leading-[18px] text-secondary">
            {deviceSummary(device)}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 font-mono text-[10px] leading-[15px] text-muted">
            <span>{device.deviceId ?? "device id not reported"}</span>
            <span aria-hidden="true">·</span>
            <span>{serverAddress}</span>
            <span aria-hidden="true">·</span>
            <span>
              {connected
                ? `${formatUptime(device.connectedAtMs, nowMs)} connected · last activity ${formatClockFromMs(device.lastActivityAtMs)}`
                : `disconnected at ${device.disconnectedAtMs ? formatClockFromMs(device.disconnectedAtMs) : "unknown time"}`}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            <span className="font-mono text-[9px] uppercase leading-4 tracking-[0.04em] text-muted">
              Capabilities:
            </span>
            {indicators.map((indicator) => (
              <span
                key={indicator.capability}
                className="inline-flex items-center gap-1"
                title={
                  indicator.available ? "Reported by this client" : "Not reported by this client"
                }
              >
                <Badge tone="neutral" className={capabilityTone(indicator.available)}>
                  {indicator.label}
                </Badge>
                <span
                  className={cn(
                    "font-mono text-[9px] leading-3",
                    indicator.available ? "text-secondary" : "text-muted",
                  )}
                >
                  {indicator.available ? "available" : "not reported"}
                </span>
              </span>
            ))}
            <span className="ml-auto font-mono text-[10px] leading-[14px] text-muted">
              {device.eventsReceived} event{device.eventsReceived === 1 ? "" : "s"}
              {device.droppedReported > 0 ? ` · ${device.droppedReported} dropped` : ""}
            </span>
          </div>
          {device.deviceId === null || device.platform === null || device.appName === null ? (
            <p className="mt-1 font-mono text-[10px] leading-4 text-muted">
              Some identity fields were not reported by this client and show as “Not reported” in
              connection details.
            </p>
          ) : null}

          {editing ? (
            <form
              className="mt-2 flex flex-wrap items-center gap-1.5"
              onSubmit={(event) => void handleSaveAlias(event)}
            >
              <label htmlFor={`alias-${device.sessionId}`} className="sr-only">
                Device alias for {displayName}
              </label>
              <Input
                id={`alias-${device.sessionId}`}
                value={aliasDraft}
                onChange={(event) => setAliasDraft(event.target.value)}
                maxLength={64}
                placeholder="Local display name"
                aria-label={`Device alias for ${displayName}`}
                className="h-[28px] w-[190px] text-[12px]"
              />
              <Button
                type="submit"
                variant="primary"
                size="xs"
                disabled={saving}
                className="h-[28px]"
              >
                <Check aria-hidden="true" className="size-3" />
                Save alias
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={saving}
                onClick={() => {
                  setAliasDraft(device.localAlias ?? "");
                  setEditing(false);
                }}
                className="h-[28px]"
                aria-label={`Cancel alias edit for ${displayName}`}
              >
                <X aria-hidden="true" className="size-3" />
                Cancel
              </Button>
            </form>
          ) : null}

          {detailsOpen ? (
            <div className="mt-2 rounded-[4px] border border-border bg-background p-2.5">
              <FieldList
                style="inspector"
                fields={[
                  { label: "Session ID", value: device.sessionId },
                  { label: "Identity", value: identityKey },
                  { label: "Device ID", value: device.deviceId ?? "Not reported" },
                  { label: "Device name", value: device.deviceName ?? "Not reported" },
                  { label: "Application", value: device.appName ?? "Not reported" },
                  { label: "App version", value: device.appVersion ?? "Not reported" },
                  { label: "Platform", value: device.platform ?? "Not reported" },
                  { label: "OS version", value: device.osVersion ?? "Not reported" },
                  { label: "Runtime version", value: device.runtimeVersion ?? "Not reported" },
                  { label: "Client", value: `${device.clientName} ${device.clientVersion}` },
                  {
                    label: "Connected",
                    value: formatClockFromMs(device.connectedAtMs),
                  },
                  {
                    label: "Connection duration",
                    value: connected
                      ? formatUptime(device.connectedAtMs, nowMs)
                      : `${formatUptime(
                          device.connectedAtMs,
                          device.disconnectedAtMs ?? nowMs,
                        )} (ended)`,
                  },
                  {
                    label: "Last activity",
                    value: formatClockFromMs(device.lastActivityAtMs),
                  },
                  {
                    label: "Last update",
                    value: `events received: ${device.eventsReceived} · dropped reported: ${device.droppedReported}`,
                  },
                ]}
              />
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <div className="flex items-center gap-1">
            {!isActive ? (
              <Button
                variant="secondary"
                size="sm"
                className="h-[28px] gap-1 px-2 text-[11px]"
                aria-label={`Switch to ${displayName}`}
                onClick={() => onSwitch(device)}
              >
                <Check aria-hidden="true" className="size-3" />
                Switch
              </Button>
            ) : null}
            {connected ? (
              <Button
                variant="secondary"
                size="sm"
                className="h-[28px] gap-1 px-2 text-[11px]"
                aria-label={`Disconnect ${displayName}`}
                onClick={() => onDisconnect(device.sessionId)}
              >
                <PowerOff aria-hidden="true" className="size-3" />
                Disconnect
              </Button>
            ) : null}
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="xs"
              className="h-[24px] gap-1 px-1.5 text-[10px]"
              aria-label={`Rename ${displayName}`}
              title="Set a local display alias (stored on this machine only)"
              onClick={() => {
                setAliasDraft(device.localAlias ?? "");
                setEditing((value) => !value);
              }}
            >
              <Pencil aria-hidden="true" className="size-3" />
              Rename
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="h-[24px] gap-1 px-1.5 text-[10px]"
              aria-label={`Connection details for ${displayName}`}
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((value) => !value)}
            >
              {detailsOpen ? (
                <ChevronDown aria-hidden="true" className="size-3" />
              ) : (
                <ChevronRight aria-hidden="true" className="size-3" />
              )}
              Details
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PairingSection({ status }: { status: ServerStatus | null }) {
  const rotatePairingToken = useConnectionStore((state) => state.rotatePairingToken);
  if (!status) {
    return (
      <section className="rounded-[4px] border border-border bg-background p-3">
        <h3 className="mb-2 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
          Pairing credential
        </h3>
        <p className="text-[12px] leading-relaxed text-secondary">
          The embedded server generates a development pairing credential when the native desktop app
          starts. Browser preview never creates or displays a credential.
        </p>
      </section>
    );
  }
  return (
    <section className="rounded-[4px] border border-border bg-background p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
          Pairing credential
        </h3>
        <Badge tone="primary" className="font-mono">
          Dev only · ephemeral
        </Badge>
      </div>
      <PairingTokenBox
        pairing={status.pairing}
        onRegenerate={() => {
          void rotatePairingToken();
        }}
      />
      <p className="mt-2 text-[11px] leading-4 text-muted">
        Regenerating revokes authorization for future connections. Currently connected devices stay
        connected until you disconnect them.
      </p>
    </section>
  );
}

function sortDevices(devices: LiveDevice[]): LiveDevice[] {
  return devices.slice().sort((left, right) => {
    if (left.status !== right.status) {
      return left.status === "connected" ? -1 : 1;
    }
    return right.connectedAtMs - left.connectedAtMs;
  });
}

export function DeviceDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useRouteStore((state) => state.navigate);
  const route = useRouteStore((state) => state.route);
  const port = usePreferencesStore((state) => state.preferences.port);
  const mode = useConnectionStore((state) => state.mode);
  const status = useConnectionStore((state) => state.status);
  const forwardPort = status?.port ?? port;
  const adbReverseCommand = `adb reverse tcp:${forwardPort} tcp:${forwardPort}`;
  const stopServer = useConnectionStore((state) => state.stopServer);
  const restartServer = useConnectionStore((state) => state.restartServer);
  const disconnectDevice = useConnectionStore((state) => state.disconnectDevice);
  const renameDevice = useConnectionStore((state) => state.renameDevice);
  const selection = useActiveDeviceStore((state) => state.selection);
  const selectDevice = useActiveDeviceStore((state) => state.selectDevice);
  const clearActiveDevice = useActiveDeviceStore((state) => state.clearActiveDevice);
  const nowMs = useNow(1000);
  const desktop = isDesktopBackend();
  const isWelcome = route === "welcome";
  const address = status?.address ?? websocketAddress(port);
  const serverView = serverDialogState(mode, status, port);
  const devices = sortDevices(status?.devices ?? []);
  const connectedCount = devices.filter((device) => device.status === "connected").length;
  const disconnectedCount = devices.length - connectedCount;
  const activeLiveDevice = resolveActiveLiveDevice(status, selection);
  const activeRecord = resolveSelectedDeviceRecord(status, selection);

  const goTo = (target: "welcome" | "logs") => {
    onOpenChange(false);
    navigate(target);
  };

  const handleSwitch = (device: LiveDevice) => {
    selectDevice({
      identityKey: resolveDeviceIdentityKey(device),
      sessionId: device.sessionId,
    });
    onOpenChange(false);
    if (isWelcome) {
      navigate("overview");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(820px,calc(100vw-32px))]">
        <DialogHeader
          title="Devices & connection"
          description="Multiple loopback clients can connect at once. Switch the active device context, set a local alias, disconnect a client or revoke future pairing."
        />
        <DialogBody className="space-y-3">
          <section className="rounded-[4px] border border-border bg-background p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <StatusDot tone={serverView.tone} />
                <span className="truncate text-[12px] font-medium text-foreground">
                  {serverView.label}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {desktop && status?.state === "running" ? (
                  <Button
                    variant="secondary"
                    size="xs"
                    className="h-[26px] gap-1 px-2 text-[11px]"
                    onClick={() => {
                      void stopServer();
                    }}
                  >
                    <PowerOff aria-hidden="true" className="size-3" />
                    Stop server
                  </Button>
                ) : null}
                {desktop && status && status.state !== "running" ? (
                  <Button
                    variant="secondary"
                    size="xs"
                    className="h-[26px] gap-1 px-2 text-[11px]"
                    onClick={() => {
                      void restartServer(status.port);
                    }}
                  >
                    <RefreshCw aria-hidden="true" className="size-3" />
                    Start server
                  </Button>
                ) : null}
                <CopyButton
                  text={address}
                  label="WebSocket address"
                  className="size-7 border border-border bg-surface"
                />
              </div>
            </div>
            <p className="mt-1 text-[11px] leading-4 text-muted">{serverView.detail}</p>
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-[3px] border border-border bg-[var(--code-bg)] px-2 py-1.5 font-mono text-[12px] text-foreground">
                {address}
              </code>
            </div>
            <p className="mt-2 text-[11px] leading-4 text-muted">
              Connecting an Android device or emulator? Run{" "}
              <code className="rounded-[3px] border border-border bg-[var(--code-bg)] px-1 py-0.5 font-mono text-[10px] text-secondary">
                {adbReverseCommand}
              </code>{" "}
              before pressing Connect. Without the adb reverse tunnel the app shows “Connection
              failed”.
            </p>
          </section>

          <PairingSection status={status} />

          {status?.lastFailure ? (
            <section
              role="alert"
              className="flex items-start gap-2 rounded-[4px] border tint-error px-3 py-2"
            >
              <Unplug aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-error" />
              <div className="min-w-0 flex-1">
                <div className="font-mono text-[10px] font-medium uppercase leading-4 tracking-[0.04em] text-error">
                  Last handshake rejected · {status.lastFailure.code}
                </div>
                <div className="text-[12px] leading-[18px] text-secondary">
                  {status.lastFailure.message}
                </div>
                <div className="font-mono text-[10px] leading-4 text-muted">
                  {formatClockFromMs(status.lastFailure.atMs)} · {status.handshakeFailures} failed ·{" "}
                  {status.handshakeAttempts} attempts this run
                </div>
              </div>
            </section>
          ) : null}

          <section>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h3 className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
                Connections
              </h3>
              <Badge tone="neutral" className="font-mono">
                {devices.length} devices · {connectedCount} connected
                {disconnectedCount > 0 ? ` · ${disconnectedCount} disconnected` : ""}
              </Badge>
              {selection ? (
                <Button
                  variant="ghost"
                  size="xs"
                  className="ml-auto h-[24px] px-1.5 text-[10px]"
                  onClick={clearActiveDevice}
                >
                  Clear active context
                </Button>
              ) : null}
            </div>
            {status?.connecting && !activeLiveDevice ? (
              <div
                role="status"
                className="mb-2 flex items-center gap-2 rounded-[4px] border border-border bg-surface px-3 py-2 font-mono text-[10px] leading-4 text-warning"
              >
                <RefreshCw aria-hidden="true" className="size-3 motion-safe:animate-spin" />
                Handshake in progress from {status.connecting.clientName}
                {status.connecting.identityKey ? ` · ${status.connecting.identityKey}` : ""}
              </div>
            ) : null}
            {devices.length === 0 ? (
              <EmptyState
                compact
                icon={PlugZap}
                title="No live devices connected"
                description="Start the playground, paste the pairing credential in its connection screen and press Connect. The authenticated log preview appears in ReactoCrown immediately."
                className="rounded-[4px] border border-border bg-background"
              />
            ) : (
              <div className="overflow-hidden rounded-[4px] border border-border bg-background">
                {devices.map((device) => (
                  <DeviceRow
                    key={device.sessionId}
                    device={device}
                    status={status}
                    serverAddress={address}
                    nowMs={nowMs}
                    isActive={activeRecord?.sessionId === device.sessionId}
                    onSwitch={handleSwitch}
                    onDisconnect={(sessionId) => {
                      void disconnectDevice(sessionId);
                    }}
                    onRename={renameDevice}
                  />
                ))}
              </div>
            )}
            {devices.length > 0 ? (
              <p className="mt-1.5 font-mono text-[10px] leading-4 text-muted">
                Reconnecting creates a new session under the same device identity. Local aliases are
                stored only on this machine; disconnected sessions stay read-only in local storage.
              </p>
            ) : null}
          </section>

          <section>
            <h3 className="mb-2 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
              Current workspace
            </h3>
            {isWelcome ? (
              <div className="rounded-[4px] border border-border bg-surface-elevated p-3">
                <div className="flex items-start gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-[4px] bg-primary-muted text-primary">
                    <PlugZap aria-hidden="true" className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className="font-display text-[13px] font-semibold text-foreground">
                      No workspace open
                    </span>
                    <p className="mt-0.5 text-[12px] text-secondary">
                      First-launch connection setup is active.
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted">
                      Open the demo workspace to inspect fictional fixture data. Live devices are
                      listed above and stay separate from demo fixtures.
                    </p>
                  </div>
                </div>
              </div>
            ) : activeLiveDevice ? (
              <div className="rounded-[4px] border border-border bg-surface-elevated p-3">
                <div className="flex items-start gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-[4px] bg-primary-muted text-primary">
                    <Smartphone aria-hidden="true" className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-[13px] font-semibold text-foreground">
                        {effectiveDeviceName(activeLiveDevice)}
                      </span>
                      <Badge tone="success" className="font-mono uppercase">
                        Active live device
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[12px] text-secondary">
                      {deviceSummary(activeLiveDevice)}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted">
                      Overview, Logs and Network Requests follow this device&apos;s live session.
                      Remote actions remain scoped to the connected client.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-[4px] border border-border bg-surface-elevated p-3">
                <div className="flex items-start gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-[4px] bg-primary-muted text-primary">
                    <Monitor aria-hidden="true" className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-[13px] font-semibold text-foreground">
                        Demo workspace
                      </span>
                      <DemoFixtureBadge showIcon />
                    </div>
                    <p className="mt-0.5 text-[12px] text-secondary">
                      Ledger Lantern (Demo) · Pixel 8 Emulator (fictional)
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted">
                      Fictional fixture data. Not a live connection, and remote commands are
                      unavailable.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </section>
        </DialogBody>
        <DialogFooter>
          {!isWelcome ? (
            <Button variant="secondary" onClick={() => goTo("welcome")}>
              <PlugZap aria-hidden="true" className="size-3.5" />
              Connection setup
            </Button>
          ) : null}
          <Button variant="primary" onClick={() => goTo("logs")}>
            <Monitor aria-hidden="true" className="size-3.5" />
            Open demo workspace
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
