import type { KeyboardEvent } from "react";
import { LevelBadge } from "@/components/TechnicalBadges";
import type { DemoLogEntry } from "@/features/demo/demo-data";
import { formatClockTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export function LogsTable({
  entries,
  selectedId,
  onSelect,
}: {
  entries: readonly DemoLogEntry[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const handleRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, id: string) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(id);
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table
        className="w-full min-w-[560px] table-fixed border-collapse text-left"
        aria-label="Demo log entries"
        data-testid="logs-table"
      >
        <colgroup>
          <col className="w-[100px]" />
          <col className="w-[64px]" />
          <col className="w-[134px]" />
          <col />
        </colgroup>
        <thead className="sticky top-0 z-10 bg-sidebar">
          <tr className="h-7 border-b border-border">
            <th
              scope="col"
              className="h-7 pl-[10px] pr-[10px] text-left font-mono text-[10px] font-medium uppercase leading-[14px] tracking-[0.04em] text-muted"
            >
              Time
            </th>
            <th
              scope="col"
              className="h-7 pr-[10px] text-left font-mono text-[10px] font-medium uppercase leading-[14px] tracking-[0.04em] text-muted"
            >
              Level
            </th>
            <th
              scope="col"
              className="h-7 pr-[10px] text-left font-mono text-[10px] font-medium uppercase leading-[14px] tracking-[0.04em] text-muted"
            >
              Source
            </th>
            <th
              scope="col"
              className="h-7 pr-[12px] text-left font-mono text-[10px] font-medium uppercase leading-[14px] tracking-[0.04em] text-muted"
            >
              Message
            </th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => {
            const selected = entry.id === selectedId;
            return (
              <tr
                key={entry.id}
                data-log-id={entry.id}
                tabIndex={0}
                aria-selected={selected}
                onClick={() => onSelect(entry.id)}
                onKeyDown={(event) => handleRowKeyDown(event, entry.id)}
                className={cn(
                  "h-[30px] cursor-pointer border-b border-border/60 text-[13px] outline-none last:border-b-0",
                  selected
                    ? "bg-surface-selected"
                    : "hover:bg-surface-hover focus-visible:bg-surface-hover",
                )}
              >
                <td
                  className={cn(
                    "h-[30px] truncate pl-[10px] pr-[10px] align-middle font-mono text-[11px] leading-4 text-secondary",
                    selected && "shadow-[inset_2px_0_0_var(--primary)]",
                  )}
                >
                  {formatClockTime(entry.timestamp)}
                </td>
                <td className="h-[30px] truncate pr-[10px] align-middle">
                  <LevelBadge level={entry.level} />
                </td>
                <td
                  className="h-[30px] truncate pr-[10px] align-middle font-mono text-[11px] leading-4 text-secondary"
                  title={entry.source}
                >
                  {entry.source}
                </td>
                <td
                  className="h-[30px] truncate pr-[12px] align-middle text-[13px] leading-5 text-foreground"
                  title={entry.message}
                >
                  {entry.message}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
