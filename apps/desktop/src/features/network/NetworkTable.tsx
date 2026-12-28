import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp } from "lucide-react";
import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { MethodBadge, RequestStatusBadge } from "@/components/TechnicalBadges";
import type { NetworkColumnDefinition } from "@/features/network/network-table-preferences";
import {
  formatEndpoint,
  formatNetworkClock,
  formatNetworkDuration,
} from "@/features/network/network-format";
import type {
  NetworkColumnId,
  NetworkRow,
  NetworkSortField,
  SortDirection,
} from "@/features/network/network-types";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface NetworkTableHandle {
  scrollToBottom(): void;
}

interface NetworkTableProps {
  rows: readonly NetworkRow[];
  selectedRequestId: string | null;
  onSelect: (row: NetworkRow) => void;
  visibleColumns: readonly NetworkColumnDefinition[];
  widths: Record<NetworkColumnId, number>;
  onResizeColumn: (id: NetworkColumnId, width: number) => void;
  sortBy: NetworkSortField;
  sortDir: SortDirection;
  onSort: (field: NetworkSortField) => void;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  cacheLimitReached: boolean;
}

const ROW_HEIGHT = 32;

export const NetworkTable = forwardRef<NetworkTableHandle, NetworkTableProps>(function NetworkTable(
  {
    rows,
    selectedRequestId,
    onSelect,
    visibleColumns,
    widths,
    onResizeColumn,
    sortBy,
    sortDir,
    onSort,
    hasMore,
    loadingMore,
    onLoadMore,
    cacheLimitReached,
  },
  ref,
) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [resizing, setResizing] = useState<NetworkColumnId | null>(null);
  const resizeCleanupRef = useRef<(() => void) | null>(null);

  const setScrollNode = useCallback((node: HTMLDivElement | null) => {
    scrollRef.current = node;
    if (node && node.clientHeight === 0) {
      // jsdom reports zero-height viewports; browser windows provide real layout.
      Object.defineProperty(node, "clientHeight", { configurable: true, value: 600 });
      Object.defineProperty(node, "clientWidth", { configurable: true, value: 1200 });
    }
  }, []);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 20,
    getItemKey: (index) => rows[index]?.requestId ?? index,
  });

  const scrollToBottom = useCallback(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    virtualizer.scrollToIndex(Math.max(0, rows.length - 1), { align: "end" });
    element.scrollTop = element.scrollHeight;
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        const current = scrollRef.current;
        if (current) {
          current.scrollTop = current.scrollHeight;
        }
      });
    }
  }, [rows.length, virtualizer]);

  useImperativeHandle(ref, () => ({ scrollToBottom }), [scrollToBottom]);

  const gridColumns = useMemo(() => {
    const columnTemplate = visibleColumns.map((column) => `${widths[column.id]}px`);
    return ["2px", ...columnTemplate].join(" ");
  }, [visibleColumns, widths]);

  const totalWidth = useMemo(() => {
    const widthsTotal = visibleColumns.reduce((total, column) => total + widths[column.id], 0);
    const gaps = Math.max(0, visibleColumns.length) * 8;
    return Math.max(640, 2 + widthsTotal + gaps + 22);
  }, [visibleColumns, widths]);

  const handleScroll = () => {
    const element = scrollRef.current;
    if (!element || !hasMore || loadingMore || cacheLimitReached) {
      return;
    }
    if (element.scrollTop + element.clientHeight >= element.scrollHeight - 120) {
      onLoadMore();
    }
  };

  const handleRowKeyDown = (event: KeyboardEvent<HTMLDivElement>, row: NetworkRow) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(row);
    }
  };

  const startResize = (event: PointerEvent<HTMLSpanElement>, column: NetworkColumnDefinition) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    resizeCleanupRef.current?.();
    const startX = event.clientX;
    const startWidth = widths[column.id];
    setResizing(column.id);
    const handleMove = (moveEvent: globalThis.PointerEvent) => {
      onResizeColumn(column.id, startWidth + (moveEvent.clientX - startX));
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      resizeCleanupRef.current = null;
      setResizing(null);
    };
    resizeCleanupRef.current = cleanup;
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  };

  const handleResizeKey = (
    event: KeyboardEvent<HTMLSpanElement>,
    column: NetworkColumnDefinition,
  ) => {
    const step = event.shiftKey ? 32 : 8;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      onResizeColumn(column.id, widths[column.id] - step);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      onResizeColumn(column.id, widths[column.id] + step);
    } else if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      onResizeColumn(column.id, column.minWidth);
    } else if (event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      onResizeColumn(column.id, column.maxWidth);
    }
  };

  const virtualItems = virtualizer.getVirtualItems();

  const renderCell = (row: NetworkRow, column: NetworkColumnId) => {
    switch (column) {
      case "method":
        return row.method ? (
          <MethodBadge method={row.method} />
        ) : (
          <span className="font-mono text-[11px] text-muted">—</span>
        );
      case "endpoint":
        return (
          <span
            className="block truncate font-mono text-[11px] leading-4 text-foreground"
            title={row.url}
          >
            {formatEndpoint(row.url)}
          </span>
        );
      case "status":
        return (
          <RequestStatusBadge status={row.statusCode} state={row.state} transport={row.transport} />
        );
      case "type":
        return (
          <span className="font-mono text-[11px] leading-4 text-secondary">
            {row.transport === "websocket" ? "WebSocket" : (row.transport ?? "—")}
          </span>
        );
      case "duration":
        return (
          <span
            className={cn(
              "font-mono text-[11px] leading-4",
              row.state === "failed"
                ? "text-error"
                : row.state === "interrupted"
                  ? "text-warning"
                  : row.durationMs === null
                    ? "text-muted"
                    : "text-secondary",
            )}
          >
            {formatNetworkDuration(row.durationMs)}
          </span>
        );
      case "size":
        return (
          <span className="font-mono text-[11px] leading-4 text-secondary">
            {formatBytes(row.responseSizeBytes)}
          </span>
        );
      case "time":
        return (
          <span className="font-mono text-[11px] leading-4 text-muted">
            {formatNetworkClock(row.startedAtMs)}
          </span>
        );
    }
  };

  const cellClass = (column: NetworkColumnId): string => {
    switch (column) {
      case "method":
        return "truncate";
      case "endpoint":
        return "min-w-0 truncate";
      case "status":
        return "truncate";
      case "type":
        return "truncate";
      case "duration":
        return "truncate text-right";
      case "size":
        return "truncate text-right";
      case "time":
        return "truncate";
    }
  };

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      <div
        ref={setScrollNode}
        onScroll={handleScroll}
        role="table"
        aria-label="Captured network requests"
        aria-rowcount={rows.length + 1}
        data-testid="network-table"
        className="min-h-0 flex-1 overflow-auto"
      >
        <div style={{ minWidth: `${totalWidth}px` }} className="relative">
          <div
            role="row"
            className="sticky top-0 z-10 grid h-7 items-center gap-2 border-b border-border bg-sidebar pl-[10px] pr-[12px] font-mono text-[10px] font-medium uppercase leading-[14px] tracking-[0.04em] text-muted"
            style={{ gridTemplateColumns: gridColumns }}
          >
            <span aria-hidden="true" />
            {visibleColumns.map((column) => {
              const active = sortBy === column.sortField;
              const ariaSort = active ? (sortDir === "asc" ? "ascending" : "descending") : "none";
              return (
                <div
                  key={column.id}
                  role="columnheader"
                  aria-sort={ariaSort}
                  className="relative flex min-w-0 items-center"
                >
                  <button
                    type="button"
                    onClick={() => onSort(column.sortField)}
                    aria-label={`Sort by ${column.label}`}
                    title={`Sort by ${column.label}`}
                    className={cn(
                      "inline-flex min-w-0 items-center gap-1 rounded-[2px] font-mono text-[10px] font-medium uppercase leading-[14px] tracking-[0.04em] outline-none hover:text-foreground focus-visible:text-foreground",
                      active ? "text-secondary" : "text-muted",
                      column.id === "duration" || column.id === "size" ? "ml-auto" : "",
                    )}
                  >
                    <span className="truncate">{column.label}</span>
                    {active ? (
                      sortDir === "asc" ? (
                        <ArrowUp aria-hidden="true" className="size-3 shrink-0" />
                      ) : (
                        <ArrowDown aria-hidden="true" className="size-3 shrink-0" />
                      )
                    ) : null}
                  </button>
                  <span
                    role="separator"
                    aria-label={`Resize ${column.label} column`}
                    aria-orientation="vertical"
                    aria-valuemin={column.minWidth}
                    aria-valuemax={column.maxWidth}
                    aria-valuenow={widths[column.id]}
                    tabIndex={0}
                    onPointerDown={(event) => startResize(event, column)}
                    onKeyDown={(event) => handleResizeKey(event, column)}
                    onClick={(event) => event.stopPropagation()}
                    className={cn(
                      "absolute -right-2 top-1/2 z-10 h-4 w-1.5 -translate-y-1/2 cursor-col-resize touch-none rounded-full outline-none transition-colors duration-150 hover:bg-primary focus-visible:bg-primary",
                      resizing === column.id ? "bg-primary" : "bg-transparent",
                    )}
                  />
                </div>
              );
            })}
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
              const row = rows[virtualItem.index];
              if (!row) {
                return null;
              }
              const selected = row.requestId === selectedRequestId;
              return (
                <div
                  key={row.requestId}
                  data-index={virtualItem.index}
                  data-request-id={row.requestId}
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
                    height: `${ROW_HEIGHT}px`,
                    transform: `translateY(${virtualItem.start}px)`,
                    gridTemplateColumns: gridColumns,
                  }}
                  className={cn(
                    "grid cursor-pointer items-center gap-2 border-b border-border/60 text-[13px] outline-none hover:bg-surface-hover focus-visible:bg-surface-hover",
                    "pl-[10px] pr-[12px]",
                    selected ? "bg-surface-selected" : "bg-transparent",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-4 w-[2px] self-center rounded-full",
                      selected ? "bg-primary" : "bg-transparent",
                    )}
                  />
                  {visibleColumns.map((column) => (
                    <span
                      key={column.id}
                      role="gridcell"
                      className={cn("min-w-0", cellClass(column.id))}
                    >
                      {renderCell(row, column.id)}
                    </span>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {(loadingMore || cacheLimitReached) && (
        <div className="pointer-events-none absolute left-0 right-0 top-7 z-10 flex justify-center py-1">
          <span className="rounded-[3px] border border-border bg-surface px-2 py-0.5 font-mono text-[10px] leading-4 text-muted">
            {loadingMore
              ? "Loading more requests…"
              : "Loaded the newest 5,000 rows. Use search or filters to narrow older requests."}
          </span>
        </div>
      )}
    </div>
  );
});
