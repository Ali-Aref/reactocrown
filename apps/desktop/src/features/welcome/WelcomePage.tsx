import {
  ChevronRight,
  Globe,
  KeyRound,
  Lock,
  Play,
  ShieldCheck,
  Square,
  TriangleAlert,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { CodeBlock } from "@/components/CodeBlock";
import { CopyButton } from "@/components/CopyButton";
import { LogoMark } from "@/components/Logo";
import { StatusDot, type StatusDotTone } from "@/components/StatusDot";
import { Button } from "@/components/ui/button";
import { PairingCredentialCard } from "@/features/connection/PairingCredentialCard";
import { PairingDialog } from "@/features/connection/PairingDialog";
import { ConnectionStatusCard } from "@/features/connection/ConnectionStatusCard";
import { useConnectionStore } from "@/features/connection/connection-store";
import { serverStateLabel } from "@/features/connection/connection-view";
import { PortField } from "@/features/connection/PortField";
import { websocketAddress } from "@/lib/preferences-schema";
import { cn } from "@/lib/utils";

const STEP_CARD_CLASS =
  "flex flex-col gap-1.5 rounded-[5px] border border-border bg-surface px-[12px] py-[9px]";
const HELPER_CLASS = "text-[11px] leading-4 text-muted";

function SetupStepCard({
  step,
  title,
  trailing,
  className,
  children,
}: {
  step: string;
  title: string;
  trailing?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn(STEP_CARD_CLASS, className)}>
      <div className="flex h-[22px] items-center gap-2">
        <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-[3px] tint-primary px-1 font-mono text-[10px] font-medium leading-none text-primary">
          {step}
        </span>
        <h2 className="min-w-0 flex-1 truncate font-display text-[15px] font-medium leading-[22px] text-foreground">
          {title}
        </h2>
        {trailing}
      </div>
      {children}
    </section>
  );
}

function SmallBadge({
  tone,
  children,
}: {
  tone: "info" | "warning" | "primary" | "success" | "neutral";
  children: ReactNode;
}) {
  const toneClass = {
    info: "tint-info text-info",
    warning: "tint-warning text-warning",
    primary: "tint-primary text-primary",
    success: "tint-success text-success",
    neutral: "tint-muted text-secondary",
  }[tone];
  return (
    <span
      className={cn(
        "inline-flex h-[17px] shrink-0 items-center rounded-[3px] border px-1.5 font-mono text-[9px] font-medium uppercase leading-none tracking-[0.04em]",
        toneClass,
      )}
    >
      {children}
    </span>
  );
}

function LocalServerCard({ address }: { address: string }) {
  const mode = useConnectionStore((state) => state.mode);
  const status = useConnectionStore((state) => state.status);
  const restartServer = useConnectionStore((state) => state.restartServer);
  const stopServer = useConnectionStore((state) => state.stopServer);
  let dotTone: StatusDotTone = "warning";
  let label = "Starting";
  let badge = "Starting";
  if (mode === "preview") {
    dotTone = "muted";
    label = "Desktop app required";
    badge = "Preview";
  } else if (mode === "error") {
    dotTone = "error";
    label = "Bridge unavailable";
    badge = "Error";
  } else if (status?.state === "running") {
    dotTone = "success";
    label = "Running";
    badge = `v${status.protocolVersion}`;
  } else if (status?.state === "port_in_use") {
    dotTone = "error";
    label = "Port in use";
    badge = "Conflict";
  } else if (status?.state === "stopped") {
    dotTone = "muted";
    label = "Stopped";
    badge = "Stopped";
  } else if (status?.state === "error") {
    dotTone = "error";
    label = "Server error";
    badge = "Error";
  }

  const running = mode === "desktop" && status?.state === "running";
  const canStart = mode === "desktop" && status && status.state !== "running";

  return (
    <section
      aria-label="Local server"
      className="mt-0.5 flex flex-col gap-2 rounded-[5px] border border-border bg-surface p-3"
    >
      <div className="flex h-[18px] items-center gap-2">
        <span className="font-sans text-[10px] font-medium uppercase leading-[14px] tracking-[0.07em] text-muted">
          Local server
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <StatusDot tone={dotTone} />
          <span
            className={cn(
              "text-[11px] font-medium leading-4",
              dotTone === "error"
                ? "text-error"
                : dotTone === "success"
                  ? "text-success"
                  : dotTone === "warning"
                    ? "text-warning"
                    : "text-secondary",
            )}
          >
            {label}
          </span>
        </span>
        <span className="inline-flex h-4 items-center rounded-[3px] bg-surface-elevated px-1.5 font-mono text-[9px] font-medium uppercase leading-none tracking-[0.04em] text-muted">
          {badge}
        </span>
      </div>

      <div className="flex h-[34px] items-center gap-1.5 rounded-[4px] border border-border bg-background pl-2.5 pr-2">
        <Globe aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
        <code className="min-w-0 flex-1 truncate font-mono text-[12px] leading-[18px] text-foreground">
          {address}
        </code>
        <CopyButton text={address} label="WebSocket address" />
      </div>

      <PortField idPrefix="welcome-port" variant="compact" />

      {running && status ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10px] leading-[14px] text-muted">
            127.0.0.1 only · {status.connectedDevices} live ·{" "}
            {status.protocolVersion === 1 ? "protocol v1" : `protocol v${status.protocolVersion}`}
          </span>
          <Button
            variant="ghost"
            size="xs"
            className="ml-auto h-6 gap-1 px-1.5 text-[11px]"
            onClick={() => {
              void stopServer();
            }}
          >
            <Square aria-hidden="true" className="size-2.5" />
            Stop server
          </Button>
        </div>
      ) : null}
      {canStart && status ? (
        <div className="flex items-center gap-2">
          <span className="text-[11px] leading-4 text-muted">
            {status.state === "port_in_use"
              ? `Port ${status.port} is occupied.`
              : "The loopback listener is not running."}
          </span>
          <Button
            variant="secondary"
            size="xs"
            className="ml-auto h-6 px-1.5 text-[11px]"
            onClick={() => {
              void restartServer(status.port);
            }}
          >
            Start server
          </Button>
        </div>
      ) : null}
      {mode === "preview" ? (
        <p className={HELPER_CLASS}>
          Run <code className="font-mono text-[10px] text-secondary">pnpm dev:desktop</code> to
          start the embedded loopback server, generate a pairing credential and accept SDK
          connections.
        </p>
      ) : null}
      {mode === "desktop" && status ? (
        <p className={HELPER_CLASS}>
          {serverStateLabel(status)} on port {status.port}. Saving a new port restarts the server in
          place.
        </p>
      ) : null}
    </section>
  );
}

export function WelcomePage() {
  const port = usePreferencesStore((state) => state.preferences.port);
  const status = useConnectionStore((state) => state.status);
  const navigate = useRouteStore((state) => state.navigate);
  const effectivePort = status?.port ?? port;
  const address = status?.address ?? websocketAddress(effectivePort);
  const [pairingOpen, setPairingOpen] = useState(false);

  const installCommand =
    "pnpm add @reactocrown/core @reactocrown/react-native @reactocrown/protocol";
  const adbCommand = `adb reverse tcp:${effectivePort} tcp:${effectivePort}`;
  const clientSnippet = [
    'import { createReactoCrown } from "@reactocrown/react-native";',
    "",
    "if (__DEV__) {",
    "  const crown = createReactoCrown({",
    `    url: "${address}",`,
    '    token: "<development pairing credential>",',
    "  });",
    "  crown.connect();",
    '  crown.info("Hello from Expo");',
    "}",
  ].join("\n");

  const playgroundCommands = [
    "adb reverse tcp:9090 tcp:9090",
    "pnpm playground:android   # build/install the dev client",
    "pnpm dev:playground       # later Metro launches",
  ].join("\n");

  const troubleshooting = [
    {
      question: "Nothing appears after starting the app",
      answer: `Check that the server is running on port ${effectivePort}, the playground was given the exact pairing credential shown above, and adb reverse tcp:${effectivePort} tcp:${effectivePort} is active. Rejected handshakes appear in the status card.`,
    },
    {
      question: `Port ${effectivePort} is already in use`,
      answer:
        "ReactoCrown does not silently pick another port. Choose a free port from the Port in use state above; the server restarts on it and the playground URL plus adb reverse must match.",
    },
    {
      question: "A physical device cannot reach the host",
      answer:
        "Local-network mode is not available. Connect over USB with adb reverse, or wait for authenticated TLS local-network support in Sprint 12. No insecure LAN fallback is offered.",
    },
    {
      question: "The handshake was rejected as incompatible",
      answer:
        "Only protocol v1 is accepted. Update @reactocrown/react-native from this workspace, restart the app and try again.",
    },
    {
      question: "The pairing credential was rejected or expired",
      answer:
        "Credentials are generated per server run, expire after 8 hours by default and never appear in URLs. Reveal or copy the current credential above, or regenerate it, then paste it into the playground again.",
    },
  ];

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex h-full w-[440px] shrink-0 flex-col gap-3 overflow-y-auto border-r border-border bg-sidebar px-[22px] pb-4 pt-5 max-[1180px]:w-[392px]">
        <div className="flex items-center gap-3">
          <span className="flex size-[50px] shrink-0 items-center justify-center rounded-[8px] border tint-primary text-primary">
            <LogoMark className="size-[30px]" />
          </span>
          <div className="min-w-0">
            <div className="font-display text-[28px] font-semibold leading-[34px] tracking-[0.01em] text-foreground">
              ReactoCrown
            </div>
            <div className="mt-0.5 text-[13px] font-medium leading-5 text-secondary">
              Take control of your runtime.
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-0.5 text-[13px] leading-5 text-secondary">
          <p>A local-first debugging console for React Native and Expo.</p>
          <p>Pair a development build over loopback and watch its first authenticated logs live.</p>
          <p>No account, no cloud — all data stays on this machine.</p>
        </div>

        <LocalServerCard address={address} />

        <PairingCredentialCard />

        <div className="flex items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => setPairingOpen(true)}
          >
            <KeyRound aria-hidden="true" className="size-3.5 text-primary" />
            Pairing steps
          </Button>
          <span className={HELPER_CLASS}>Loopback only · credential required</span>
        </div>

        <ConnectionStatusCard />

        <section
          aria-label="Demo workspace"
          className="flex flex-col items-start gap-[7px] rounded-[5px] border border-border bg-surface-elevated p-3"
        >
          <Button
            variant="secondary"
            size="lg"
            onClick={() => navigate("logs")}
            className="gap-1.5 px-3"
          >
            <Play aria-hidden="true" className="size-3.5" />
            Open demo workspace
          </Button>
          <p className={HELPER_CLASS}>
            Explore the Logs and Network previews with clearly labeled fictional demo data. Live
            preview remains separate from the fixture rows.
          </p>
        </section>

        <div className="mt-auto flex items-center gap-1.5 whitespace-nowrap pt-2 font-mono text-[9px] leading-[14px] text-muted">
          <Lock aria-hidden="true" className="size-3 shrink-0" />
          <span>ReactoCrown v{__APP_VERSION__} · works offline · data stays on this machine</span>
        </div>
      </aside>

      <section
        aria-label="Connection setup"
        className="h-full min-w-0 flex-1 overflow-y-auto bg-background px-5 py-2.5"
      >
        <div className="flex flex-col gap-1.5">
          <header className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-[21px] font-semibold leading-[28px] tracking-[0.01em] text-foreground">
                Connect your application
              </h1>
              <p className={HELPER_CLASS}>
                The embedded server accepts authenticated protocol v1 SDK connections over loopback.
                The workspace SDK packages are wired into the Expo playground in{" "}
                <code className="font-mono text-[10px] text-secondary">apps/playground</code>.
              </p>
            </div>
            <span className="inline-flex h-[18px] shrink-0 items-center rounded-[3px] bg-surface-elevated px-1.5 font-mono text-[10px] font-medium uppercase leading-4 tracking-[0.04em] text-secondary">
              Port {effectivePort}
            </span>
          </header>

          <SetupStepCard
            step="1"
            title="Install the client"
            trailing={<SmallBadge tone="primary">Workspace packages</SmallBadge>}
          >
            <CodeBlock code={installCommand} label="install command" />
            <p className={HELPER_CLASS}>
              @reactocrown/core and @reactocrown/react-native live under{" "}
              <code className="font-mono text-[10px] text-secondary">packages/</code> in this
              repository and are not published to npm yet. The playground already consumes them via
              the pnpm workspace.
            </p>
          </SetupStepCard>

          <SetupStepCard
            step="2"
            title="Add it to your app entry"
            trailing={<SmallBadge tone="primary">Dev only</SmallBadge>}
          >
            <CodeBlock code={clientSnippet} label="client snippet" />
            <p className={HELPER_CLASS}>
              Initialize only in development builds. The SDK checks{" "}
              <code className="font-mono text-[10px] text-secondary">__DEV__</code> internally and
              stays inert in release builds (no sockets, timers or capture). Paste the credential
              from the pairing card; never put it in the URL or commit it.
            </p>
          </SetupStepCard>

          <div className="flex gap-2.5 max-[1120px]:flex-col">
            <SetupStepCard
              step="3a"
              title="Android emulator & USB"
              trailing={<SmallBadge tone="info">adb reverse</SmallBadge>}
              className="min-w-0 flex-1"
            >
              <p className="text-[12px] leading-[17px] text-secondary">
                Forward the loopback port to the emulator or USB-connected device, then keep the
                playground URL at{" "}
                <code className="font-mono text-[11px] text-foreground">
                  ws://127.0.0.1:{effectivePort}
                </code>
                .
              </p>
              <CodeBlock code={adbCommand} label="adb reverse command" />
              <p className={HELPER_CLASS}>
                The desktop server listens on 127.0.0.1 only; no LAN binding is required or offered.
              </p>
            </SetupStepCard>

            <SetupStepCard
              step="3b"
              title="Physical device"
              trailing={<SmallBadge tone="warning">USB / ADB</SmallBadge>}
              className="min-w-0 flex-1"
            >
              <p className="text-[12px] leading-[17px] text-secondary">
                Local-network connections are not available. Connect the device over USB and forward
                the loopback port, or wait for authenticated TLS local-network mode in Sprint 12.
              </p>
              <CodeBlock code={adbCommand} label="adb reverse command for USB device" />
              <p className={HELPER_CLASS}>
                Pairing uses the credential shown above in the first handshake frame. No insecure
                local-network fallback is offered.
              </p>
            </SetupStepCard>
          </div>

          <SetupStepCard
            step="4"
            title="Run this repository's playground"
            trailing={<SmallBadge tone="success">Expo dev build</SmallBadge>}
          >
            <CodeBlock code={playgroundCommands} label="playground commands" />
            <p className={HELPER_CLASS}>
              Enter the server URL and pairing credential in the playground connection screen, press
              Connect, then press “Send sample log”. The authenticated event appears in the live
              preview above and in Logs.
            </p>
          </SetupStepCard>

          <section aria-labelledby="security-heading" className={STEP_CARD_CLASS}>
            <div className="flex h-[22px] items-center gap-2">
              <span className="flex size-[18px] shrink-0 items-center justify-center rounded-[3px] tint-primary text-primary">
                <ShieldCheck aria-hidden="true" className="size-3" />
              </span>
              <h2
                id="security-heading"
                className="min-w-0 flex-1 truncate font-display text-[15px] font-medium leading-[22px] text-foreground"
              >
                Local-first by design
              </h2>
              <SmallBadge tone="primary">Loopback only</SmallBadge>
            </div>
            <p className="text-[12px] leading-[17px] text-secondary">
              The server binds to 127.0.0.1, requires the generated pairing credential for every
              handshake, rejects incompatible protocol versions, rate-limits failed attempts and
              enforces frame, batch and connection limits. The SDK redacts configured headers,
              fields and the pairing credential before events enter its bounded queue.
            </p>
            <p className={HELPER_CLASS}>
              Live events are sanitized before capture and persisted in a bounded local SQLite log
              store; the Logs inspector filters, inspects, exports and clears per session. No
              telemetry · no account · no cloud sync.
            </p>
          </section>

          <section
            aria-labelledby="troubleshooting-heading"
            className="flex flex-col gap-1.5 rounded-[5px] border border-border bg-surface px-3 py-2"
          >
            <div className="flex h-[22px] items-center gap-1.5">
              <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
              <h2
                id="troubleshooting-heading"
                className="font-display text-[15px] font-medium leading-[22px] text-foreground"
              >
                Troubleshooting
              </h2>
              <span className="ml-auto font-mono text-[10px] leading-[14px] text-muted">
                {troubleshooting.length} common issues
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              {troubleshooting.map((item) => (
                <div key={item.question} className="flex flex-col gap-0.5">
                  <div className="flex items-center gap-1.5 text-[12px] font-medium leading-[18px] text-secondary">
                    <ChevronRight aria-hidden="true" className="size-3 shrink-0 text-muted" />
                    <span>{item.question}</span>
                  </div>
                  <p className="pl-[18px] text-[11px] leading-4 text-muted">{item.answer}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </section>

      <PairingDialog open={pairingOpen} onOpenChange={setPairingOpen} />
    </div>
  );
}
