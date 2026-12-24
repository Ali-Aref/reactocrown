import { Clock, Eye, EyeOff, KeyRound, RotateCw, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { CopyButton } from "@/components/CopyButton";
import { Badge } from "@/components/ui/badge";
import { useConnectionStore } from "@/features/connection/connection-store";
import type { PairingStatus } from "@/features/connection/connection-types";
import { isDesktopBackend } from "@/features/connection/connection-ipc";
import { formatPairingExpiry } from "@/features/connection/connection-view";
import { cn } from "@/lib/utils";

const MASKED_TOKEN = "rc_••••••••••••••••••••";

function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const handle = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(handle);
  }, [intervalMs]);
  return now;
}

function PairingTokenBoxContent({
  pairing,
  onRegenerate,
  className,
}: {
  pairing: PairingStatus;
  onRegenerate?: () => void;
  className?: string;
}) {
  const [revealed, setRevealed] = useState(false);
  const now = useNow();
  const expiry = formatPairingExpiry(pairing.expiresAtMs, now);

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex min-h-[34px] items-center gap-1.5 rounded-[4px] border border-border bg-background pl-2.5 pr-1">
        <KeyRound aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
        <code
          data-testid="pairing-token"
          className="min-w-0 flex-1 truncate font-mono text-[12px] leading-[18px] text-foreground"
        >
          {revealed ? pairing.token : MASKED_TOKEN}
        </code>
        <button
          type="button"
          aria-label={revealed ? "Hide pairing credential" : "Show pairing credential"}
          title={revealed ? "Hide pairing credential" : "Show pairing credential"}
          onClick={() => setRevealed((value) => !value)}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-[4px] text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-foreground"
        >
          {revealed ? (
            <EyeOff aria-hidden="true" className="size-3.5" />
          ) : (
            <Eye aria-hidden="true" className="size-3.5" />
          )}
        </button>
        <CopyButton
          text={pairing.token}
          label="pairing credential"
          className="size-7 text-muted hover:text-foreground"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            "inline-flex items-center gap-1 font-mono text-[10px] leading-[14px]",
            expiry.expired ? "text-error" : "text-muted",
          )}
        >
          <Clock aria-hidden="true" className="size-3 shrink-0" />
          {expiry.label}
        </span>
        <span className="text-[10px] leading-[14px] text-muted">
          · required in the app handshake · never in URLs
        </span>
        {onRegenerate ? (
          <button
            type="button"
            onClick={onRegenerate}
            aria-label="Regenerate pairing credential"
            title="Regenerate pairing credential"
            className="ml-auto inline-flex h-6 shrink-0 items-center gap-1 rounded-[3px] border border-border bg-surface-elevated px-1.5 font-medium text-[11px] leading-4 text-secondary transition-colors duration-150 hover:border-border-strong hover:text-foreground"
          >
            <RotateCw aria-hidden="true" className="size-3" />
            Regenerate
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function PairingTokenBox(props: {
  pairing: PairingStatus;
  onRegenerate?: () => void;
  className?: string;
}) {
  // Key remounts the reveal state whenever the credential rotates.
  return <PairingTokenBoxContent key={props.pairing.token} {...props} />;
}

/**
 * Reusable pairing credential block shown in Connection setup and the Devices
 * dialog. The token is only ever held in desktop memory for this server run.
 */
export function PairingCredentialCard({ className }: { className?: string }) {
  const mode = useConnectionStore((state) => state.mode);
  const status = useConnectionStore((state) => state.status);
  const rotatePairingToken = useConnectionStore((state) => state.rotatePairingToken);
  const desktop = isDesktopBackend();

  if (!desktop || mode === "preview" || !status) {
    return (
      <section
        aria-label="Pairing credential"
        className={cn(
          "flex flex-col gap-1.5 rounded-[5px] border border-border bg-surface p-3",
          className,
        )}
      >
        <div className="flex items-center gap-2">
          <span className="font-sans text-[10px] font-medium uppercase leading-[14px] tracking-[0.07em] text-muted">
            Pairing credential
          </span>
          <Badge tone={mode === "error" ? "error" : "neutral"} className="ml-auto font-mono">
            {mode === "error"
              ? "Bridge error"
              : mode === "initializing"
                ? "Starting"
                : "Desktop app"}
          </Badge>
        </div>
        <p className="text-[11px] leading-4 text-muted">
          {mode === "error"
            ? "The desktop connection bridge could not be initialized. Restart the app or check the local server status."
            : "The embedded loopback server and its generated pairing credential run in the Tauri desktop app. Browser preview never starts a server or fabricates a credential."}
        </p>
      </section>
    );
  }

  return (
    <section
      aria-label="Pairing credential"
      className={cn(
        "flex flex-col gap-2 rounded-[5px] border border-border bg-surface p-3",
        className,
      )}
    >
      <div className="flex h-[18px] items-center gap-2">
        <span className="font-sans text-[10px] font-medium uppercase leading-[14px] tracking-[0.07em] text-muted">
          Pairing credential
        </span>
        <span className="ml-auto inline-flex items-center gap-1 font-mono text-[9px] uppercase leading-[14px] tracking-[0.04em] text-muted">
          <ShieldCheck aria-hidden="true" className="size-3 text-primary" />
          Dev only · ephemeral
        </span>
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
