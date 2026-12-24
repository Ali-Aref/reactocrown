import { Monitor, PlugZap } from "lucide-react";
import { usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { CopyButton } from "@/components/CopyButton";
import { DemoFixtureBadge } from "@/components/DemoFixtureBadge";
import { EmptyState } from "@/components/EmptyState";
import { StatusDot } from "@/components/StatusDot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { websocketAddress } from "@/lib/preferences-schema";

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
  const address = websocketAddress(port);
  const isWelcome = route === "welcome";

  const goTo = (target: "welcome" | "logs") => {
    onOpenChange(false);
    navigate(target);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader
          title="Devices & connection"
          description="Live devices, pairing and session switching arrive in Sprint 02 and Sprint 05."
        />
        <DialogBody className="space-y-4">
          <section className="rounded-[4px] border border-border bg-background p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <StatusDot tone="warning" />
                <span className="text-[12px] font-medium text-foreground">
                  Local server not started
                </span>
              </div>
              <Badge tone="neutral" className="font-mono">
                Sprint 02
              </Badge>
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-secondary">
              The embedded connection server is not bundled in Sprint 01. Port {port} and the
              loopback address are saved as local preferences for the Sprint 02 handshake.
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-[3px] border border-border bg-[var(--code-bg)] px-2 py-1.5 font-mono text-[12px] text-foreground">
                {address}
              </code>
              <CopyButton
                text={address}
                label="WebSocket address"
                className="size-8 border border-border bg-surface"
              />
            </div>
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
                      not available in Sprint 01.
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

          <section>
            <h3 className="mb-2 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
              Live devices
            </h3>
            <EmptyState
              compact
              icon={PlugZap}
              title="No live devices connected"
              description="Pair an Expo development build in Sprint 02. Multi-device switching and capability discovery follow in Sprint 05."
              className="rounded-[4px] border border-border bg-background"
            />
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
