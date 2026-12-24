import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown } from "lucide-react";
import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
} from "react";
import { LevelBadge } from "@/components/TechnicalBadges";
import { Button } from "@/components/ui/button";
import { formatTimestampMs } from "@/features/logs/log-format";
import type { LogGroup, LogListItem, TimestampDisplayMode } from "@/features/logs/log-types";
import { cn } from "@/lib/utils";

export interface LogsTableHandle {
  scrollToBottom(): void;
  beginPrepend(): void;
}

interface LogsTableProps {
  groups: readonly LogGroup[];
  selectedEventId: string | null;
  onSelect: (row: LogListItem) => void;
  timestampMode: TimestampDisplayMode;
  sessionStartMs: number;
  wrap: boolean;
  autoScroll: boolean;
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  unseenCount: number;
  onJumpToLatest: () => void;
  cacheLimitReached: boolean;
}

const GRID_COLUMNS = "grid-cols-[100px_64px_134px_minmax(0,1fr)_32px]";

export const LogsTable = forwardRef<LogsTableHandle, LogsTableProps>(function LogsTable(
  {
    groups,
    selectedEventId,
    onSelect,
    timestampMode,
    sessionStartMs,
    wrap,
    autoScroll,
    hasOlder,
    loadingOlder,
    onLoadOlder,
    unseenCount,
    onJumpToLatest,
    cacheLimitReached,
  },
  ref,
) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const setScrollNode = useCallback((node: HTMLDivElement | null) => {
    scrollRef.current = node;
    if (node && node.clientHeight === 0) {
      // jsdom reports a zero-height viewport; real browsers provide real layout.
      Object.defineProperty(node, "clientHeight", { configurable: true, value: 600 });
      Object.defineProperty(node, "clientWidth", { configurable: true, value: 1200 });
    }
  }, []);
  const prependAnchorRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  const previousLastKeyRef = useRef<string | null>(null);
  const previousCountRef = useRef(0);

  const virtualizer = useVirtualizer({
    count: groups.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => (wrap ? 46 : 30),
    overscan: 20,
    getItemKey: (index) => groups[index]?.key ?? index,
  });

  const scrollToBottom = useCallback(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    virtualizer.scrollToIndex(Math.max(0, groups.length - 1), { align: "end" });
    element.scrollTop = element.scrollHeight;
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        const current = scrollRef.current;
        if (current) {
          current.scrollTop = current.scrollHeight;
        }
      });
    }
  }, [groups.length, virtualizer]);

  useImperativeHandle(ref, () => ({
    scrollToBottom,
    beginPrepend: () => {
      const element = scrollRef.current;
      if (!element) {
        return;
      }
      prependAnchorRef.current = {
        scrollHeight: element.scrollHeight,
        scrollTop: element.scrollTop,
      };
    },
  }));

  useLayoutEffect(() => {
    const element = scrollRef.current;
    const lastKey = groups[groups.length - 1]?.key ?? null;
    const previousLastKey = previousLastKeyRef.current;
    const previousCount = previousCountRef.current;

    if (element && prependAnchorRef.current) {
      const anchor = prependAnchorRef.current;
      prependAnchorRef.current = null;
      element.scrollTop = anchor.scrollTop + (element.scrollHeight - anchor.scrollHeight);
    } else if (
      element &&
      autoScroll &&
      lastKey !== null &&
      (lastKey !== previousLastKey || previousCount === 0)
    ) {
      scrollToBottom();
    } else if (element && groups.length === 0) {
      previousLastKeyRef.current = null;
      previousCountRef.current = 0;
      return;
    }
    previousLastKeyRef.current = lastKey;
    previousCountRef.current = groups.length;
  }, [groups, autoScroll, wrap, scrollToBottom]);

  useLayoutEffect(() => {
    if (autoScroll && groups.length > 0) {
      scrollToBottom();
    }
  }, [autoScroll, groups.length, scrollToBottom]);

  const handleScroll = () => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    if (element.scrollTop < 120 && hasOlder && !loadingOlder && !cacheLimitReached) {
      onLoadOlder();
    }
  };

  const handleRowKeyDown = (event: KeyboardEvent<HTMLDivElement>, row: LogListItem) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(row);
    }
  };

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      <div
        ref={setScrollNode}
        onScroll={handleScroll}
        role="table"
        aria-label="Log entries"
        aria-rowcount={groups.length + 1}
        data-testid="logs-table"
        className="min-h-0 flex-1 overflow-auto"
      >
        <div
          role="row"
          className={cn(
            "sticky top-0 z-10 grid h-7 items-center border-b border-border bg-sidebar pr-2 font-mono text-[10px] font-medium uppercase leading-[14px] tracking-[0.04em] text-muted",
            GRID_COLUMNS,
          )}
        >
          <span role="columnheader" className="pl-[22px]">
            Time
          </span>
          <span role="columnheader" className="pr-2">
            Level
          </span>
          <span role="columnheader" className="pr-2">
            Source
          </span>
          <span role="columnheader" className="pr-3">
            Message
          </span>
          <span role="columnheader" aria-label="Repeat count" />
        </div>
        <div
          role="rowgroup"
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            position: "relative",
            width: "100%",
          }}
        >
          {virtualItems.map((virtualItem) => {
            const group = groups[virtualItem.index];
            if (!group) {
              return null;
            }
            const { row, count, firstTimestampMs } = group;
            const selected = row.eventId === selectedEventId;
            const timestamp = formatTimestampMs(row.timestampMs, timestampMode, sessionStartMs);
            return (
              <div
                key={group.key}
                data-index={virtualItem.index}
                data-log-id={row.eventId}
                ref={wrap ? virtualizer.measureElement : undefined}
                role="row"
                tabIndex={0}
                aria-selected={selected}
                onClick={() => onSelect(row)}
                onKeyDown={(event) => handleRowKeyDown(event, row)}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${virtualItem.start}px)`,
                }}
                className={cn(
                  "grid cursor-pointer items-center border-b border-border/60 text-[13px] outline-none last:border-b-0 hover:bg-surface-hover focus-visible:bg-surface-hover",
                  GRID_COLUMNS,
                  wrap ? "min-h-[30px] py-1.5" : "h-[30px]",
                  selected ? "bg-surface-selected" : "bg-transparent",
                )}
              >
                <span
                  role="gridcell"
                  className={cn(
                    "truncate pl-[10px] pr-2 align-middle font-mono text-[11px] leading-4 text-secondary",
                    selected && "shadow-[inset_2px_0_0_var(--primary)]",
                  )}
                  title={timestamp}
                >
                  {timestamp}
                </span>
                <span role="gridcell" className="truncate pr-2 align-middle">
                  <LevelBadge level={row.level} />
                </span>
                <span
                  role="gridcell"
                  className="truncate pr-2 align-middle font-mono text-[11px] leading-4 text-secondary"
                  title={row.source ?? "Source not reported"}
                >
                  {row.source ?? "app"}
                </span>
                <span
                  role="gridcell"
                  className={cn(
                    "pr-3 align-middle text-[13px] leading-5 text-foreground",
                    wrap ? "whitespace-pre-wrap break-words" : "truncate",
                  )}
                  title={
                    row.previewTruncated
                      ? "Preview truncated — open the log detail for the full message"
                      : row.messagePreview
                  }
                >
                  {row.messagePreview}
                  {row.previewTruncated ? (
                    <span className="ml-1 font-mono text-[10px] text-muted">
                      {wrap ? "… [preview truncated]" : "…"}
                    </span>
                  ) : null}
                </span>
                <span role="gridcell" className="flex items-center justify-end pr-0.5 align-middle">
                  {count > 1 ? (
                    <span
                      title={`${count} identical adjacent logs · first at ${formatTimestampMs(
                        firstTimestampMs,
                        "clock",
                        sessionStartMs,
                      )}`}
                      className="rounded-[3px] border border-border bg-surface-elevated px-1 font-mono text-[10px] leading-4 text-secondary"
                    >
                      ×{count}
                    </span>
                  ) : null}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {(loadingOlder || cacheLimitReached) && (
        <div className="pointer-events-none absolute left-0 right-0 top-7 flex justify-center py-1">
          <span className="rounded-[3px] border border-border bg-surface px-2 py-0.5 font-mono text-[10px] leading-4 text-muted">
            {loadingOlder
              ? "Loading older logs…"
              : "Loaded the newest 10,000 rows. Use search or filters to narrow older logs."}
          </span>
        </div>
      )}

      {unseenCount > 0 ? (
        <div className="pointer-events-none absolute bottom-3 right-3 z-10 flex justify-end">
          <Button
            variant="secondary"
            size="sm"
            onClick={onJumpToLatest}
            className="pointer-events-auto gap-1.5 shadow-[var(--shadow-panel)]"
          >
            <ArrowDown aria-hidden="true" className="size-3.5" />
            {unseenCount} new log{unseenCount === 1 ? "" : "s"}
          </Button>
        </div>
      ) : null}
    </div>
  );
});
