import { Radio, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { LevelBadge } from "@/components/TechnicalBadges";
import { useConnectionStore } from "@/features/connection/connection-store";
import { formatClockFromMs } from "@/features/connection/connection-view";

const MAX_VISIBLE_ROWS = 60;

/**
 * Bounded in-memory preview of real authenticated SDK logs. Kept clearly
 * separate from the fictional demo fixture table; persistent Logs replace this
 * preview in Sprint 03.
 */
export function LivePreviewPanel() {
  const mode = useConnectionStore((state) => state.mode);
  const status = useConnectionStore((state) => state.status);
  const liveLogs = useConnectionStore((state) => state.liveLogs);
  const received = useConnectionStore((state) => state.receivedLiveLogs);
  const lost = useConnectionStore((state) => state.lostLiveLogs);

  const activeDevice = status?.devices.find((device) => device.status === "connected") ?? null;
  if (mode !== "desktop" || (!activeDevice && liveLogs.length === 0)) {
    return null;
  }

  const rows = liveLogs.slice(-MAX_VISIBLE_ROWS).reverse();
  const deviceLabel = activeDevice
    ? `${activeDevice.name}${activeDevice.appName ? ` · ${activeDevice.appName}` : ""}${activeDevice.platform ? ` · ${activeDevice.platform}` : ""}`
    : `${liveLogs[liveLogs.length - 1]?.deviceName ?? "Device"} · disconnected`;

  return (
    <section
      aria-label="Live log preview"
      data-testid="live-preview-panel"
      className="flex max-h-[220px] shrink-0 flex-col border-b border-border bg-surface"
    >
      <div className="flex h-[34px] shrink-0 items-center gap-2 border-b border-border px-4">
        <Radio
          aria-hidden="true"
          className={activeDevice ? "size-3.5 text-primary" : "size-3.5 text-muted"}
        />
        <span className="font-display text-[13px] font-semibold leading-5 text-foreground">
          Live preview
        </span>
        <Badge tone={activeDevice ? "success" : "neutral"} className="font-mono">
          {activeDevice ? "Authenticated" : "Disconnected"}
        </Badge>
        <span className="min-w-0 truncate font-mono text-[11px] leading-4 text-muted">
          {deviceLabel}
        </span>
        <span className="ml-auto shrink-0 font-mono text-[10px] leading-[14px] text-muted">
          {received} received · {liveLogs.length}/200 kept in memory · not persisted
        </span>
      </div>
      {lost > 0 || (status?.totalDropped ?? 0) > 0 ? (
        <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-4 py-1.5 font-mono text-[10px] leading-4 text-warning">
          <TriangleAlert aria-hidden="true" className="size-3 shrink-0" />
          <span>
            {lost > 0
              ? `${lost} live preview updates were coalesced/dropped by the bounded channel`
              : ""}
            {lost > 0 && (status?.totalDropped ?? 0) > 0 ? " · " : ""}
            {status?.totalDropped
              ? `${status.totalDropped} events reported dropped by the SDK queue`
              : ""}
          </span>
        </div>
      ) : null}
      {rows.length === 0 ? (
        <div className="px-4 py-3 text-[12px] leading-5 text-muted">
          Connected. Press “Send sample log” in the playground to see the first authenticated log
          here and in Connection setup.
        </div>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 py-1">
          {rows.map((log) => (
            <li
              key={`${log.sessionId}-${log.id}`}
              className="flex items-start gap-2 rounded-[3px] px-2 py-[3px] font-mono text-[11px] leading-[17px] hover:bg-surface-hover"
            >
              <span className="w-[82px] shrink-0 text-muted">
                {formatClockFromMs(log.timestamp)}
              </span>
              <span className="w-[52px] shrink-0">
                <LevelBadge level={log.level} className="text-[11px]" />
              </span>
              <span className="w-[110px] shrink-0 truncate text-muted" title={log.deviceName}>
                {log.source ?? "app"}
              </span>
              <span className="min-w-0 flex-1 break-words text-foreground">
                {log.message}
                {log.truncated ? (
                  <span className="ml-1 text-muted">[preview truncated]</span>
                ) : null}
              </span>
              <span className="hidden w-[110px] shrink-0 truncate text-right text-muted xl:block">
                {log.deviceName}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
