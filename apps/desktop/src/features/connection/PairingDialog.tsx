import { KeyRound, ShieldCheck, Smartphone } from "lucide-react";
import { useConnectionStore } from "@/features/connection/connection-store";
import { PairingTokenBox } from "@/features/connection/PairingCredentialCard";
import { CopyButton } from "@/components/CopyButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { websocketAddress } from "@/lib/preferences-schema";

/** Modal pairing flow with the same compact HUD surface language as other dialogs. */
export function PairingDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const status = useConnectionStore((state) => state.status);
  const rotatePairingToken = useConnectionStore((state) => state.rotatePairingToken);
  const port = status?.port ?? 9090;
  const address = status?.address ?? websocketAddress(port);
  const adbCommand = `adb reverse tcp:${port} tcp:${port}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(600px,calc(100vw-32px))]">
        <DialogHeader
          title="Pair your development app"
          description="The ReactoCrown server listens on loopback only. Enter this credential in the ReactoCrown Playground connection screen."
        />
        <DialogBody className="space-y-3">
          <section className="rounded-[5px] border border-border bg-surface p-3">
            <div className="mb-2 flex items-center gap-2">
              <Smartphone aria-hidden="true" className="size-3.5 text-primary" />
              <h3 className="font-display text-[14px] font-medium leading-[20px] text-foreground">
                Playground connection
              </h3>
              <Badge
                tone={status?.state === "running" ? "success" : "warning"}
                className="ml-auto font-mono"
              >
                {status?.state === "running" ? "Server running" : "Server unavailable"}
              </Badge>
            </div>
            <div className="flex items-center gap-2 rounded-[4px] border border-border bg-background px-2.5 py-2">
              <span className="w-[72px] shrink-0 font-mono text-[10px] uppercase leading-4 text-muted">
                Server URL
              </span>
              <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground">
                {address}
              </code>
              <CopyButton text={address} label="WebSocket address" className="size-7" />
            </div>
            <p className="mt-2 text-[11px] leading-4 text-muted">
              The credential is required in the first handshake frame. It is never accepted from the
              URL or query string.
            </p>
          </section>

          <section className="rounded-[5px] border border-border bg-surface p-3">
            <div className="mb-2 flex items-center gap-2">
              <KeyRound aria-hidden="true" className="size-3.5 text-primary" />
              <h3 className="font-display text-[14px] font-medium leading-[20px] text-foreground">
                Development credential
              </h3>
            </div>
            {status ? (
              <PairingTokenBox
                pairing={status.pairing}
                onRegenerate={() => {
                  void rotatePairingToken();
                }}
              />
            ) : (
              <p className="text-[12px] leading-5 text-secondary">
                Start the native desktop app to generate a pairing credential.
              </p>
            )}
            <p className="mt-2 text-[11px] leading-4 text-muted">
              Generated for this server run and expires automatically. Regenerating invalidates the
              previous credential; existing connections remain open until disconnected.
            </p>
          </section>

          <section className="rounded-[5px] border border-border bg-surface p-3">
            <div className="mb-2 flex items-center gap-2">
              <ShieldCheck aria-hidden="true" className="size-3.5 text-primary" />
              <h3 className="font-display text-[14px] font-medium leading-[20px] text-foreground">
                Loopback forwarding
              </h3>
              <Badge tone="info" className="ml-auto font-mono">
                USB / emulator
              </Badge>
            </div>
            <div className="flex items-center gap-2 rounded-[4px] border border-border bg-background px-2.5 py-2">
              <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground">
                {adbCommand}
              </code>
              <CopyButton text={adbCommand} label="adb reverse command" className="size-7" />
            </div>
            <p className="mt-2 text-[11px] leading-4 text-muted">
              Local-network connections are not available. On a physical Android device over USB,
              run adb reverse before connecting. No credential belongs in logs, exports or source
              control.
            </p>
          </section>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="primary">Done</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
