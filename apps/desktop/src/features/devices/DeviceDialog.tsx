import { Monitor, PlugZap, PowerOff, RefreshCw, Smartphone, Unplug } from "lucide-react";
import { usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { CopyButton } from "@/components/CopyButton";
import { DemoFixtureBadge } from "@/components/DemoFixtureBadge";
import { EmptyState } from "@/components/EmptyState";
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
import { websocketAddress } from "@/lib/preferences-schema";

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

function DeviceRow({
  device,
  serverAddress,
  nowMs,
  onDisconnect,
}: {
  device: LiveDevice;
  serverAddress: string;
  nowMs: number;
  onDisconnect: (sessionId: string) => void;
}) {
  const connected = device.status === "connected";
  return (
    <div className="flex flex-col gap-2 border-t border-border px-3 py-3 first:border-t-0">
      <div className="flex items-start gap-3">
        <span className={cnIconClass(connected)} aria-hidden="true">
          <Smartphone className="size-[17px]" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-display text-[14px] font-semibold leading-5 text-foreground">
              {device.name}
            </span>
            <Badge
              tone={connected ? "success" : "neutral"}
              className="h-[17px] font-mono text-[9px] uppercase"
            >
              {connected ? "Connected" : "Disconnected"}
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
            {device.capabilities.length > 0 ? (
              device.capabilities.map((capability) => (
                <Badge
                  key={capability}
                  tone="neutral"
                  className="h-[17px] px-1.5 font-mono text-[9px]"
                >
                  {capability}
                </Badge>
              ))
            ) : (
              <span className="text-[10px] leading-4 text-muted">none reported</span>
            )}
            <span className="ml-auto font-mono text-[10px] leading-[14px] text-muted">
              {device.eventsReceived} event{device.eventsReceived === 1 ? "" : "s"}
              {device.droppedReported > 0 ? ` · ${device.droppedReported} dropped` : ""}
            </span>
          </div>
        </div>
        {connected ? (
          <Button
            variant="secondary"
            size="sm"
            className="h-[28px] shrink-0 gap-1 px-2 text-[11px]"
            aria-label={`Disconnect ${device.name}`}
            onClick={() => onDisconnect(device.sessionId)}
          >
            <PowerOff aria-hidden="true" className="size-3.5" />
            Disconnect
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function cnIconClass(connected: boolean): string {
  return connected
    ? "grid size-8 shrink-0 place-items-center rounded-[4px] bg-primary-muted text-primary"
    : "grid size-8 shrink-0 place-items-center rounded-[4px] border border-border bg-surface-elevated text-muted";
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
    </section>
  );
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
  const stopServer = useConnectionStore((state) => state.stopServer);
  const restartServer = useConnectionStore((state) => state.restartServer);
  const disconnectDevice = useConnectionStore((state) => state.disconnectDevice);
  const nowMs = useNow(1000);
  const desktop = isDesktopBackend();
  const isWelcome = route === "welcome";
  const address = status?.address ?? websocketAddress(port);
  const serverView = serverDialogState(mode, status, port);
  const devices = status?.devices ?? [];
  const connectedCount = devices.filter((device) => device.status === "connected").length;
  const disconnectedCount = devices.length - connectedCount;

  const goTo = (target: "welcome" | "logs") => {
    onOpenChange(false);
    navigate(target);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(760px,calc(100vw-32px))]">
        <DialogHeader
          title="Devices & connection"
          description="Loopback devices paired with the embedded server. Multi-device switching and persistent sessions arrive in Sprint 05."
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
            <div className="mb-2 flex items-center gap-2">
              <h3 className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
                Connections
              </h3>
              <Badge tone="neutral" className="font-mono">
                {devices.length} devices · {connectedCount} connected
                {disconnectedCount > 0 ? ` · ${disconnectedCount} disconnected` : ""}
              </Badge>
            </div>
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
                    serverAddress={address}
                    nowMs={nowMs}
                    onDisconnect={(sessionId) => {
                      void disconnectDevice(sessionId);
                    }}
                  />
                ))}
              </div>
            )}
            {devices.length > 0 ? (
              <p className="mt-1.5 font-mono text-[10px] leading-4 text-muted">
                Reconnecting creates a new session. Full device switching and rename actions arrive
                in Sprint 05.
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
