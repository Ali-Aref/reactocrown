import type { KeyboardEvent } from "react";
import { MethodBadge, RequestStatusBadge } from "@/components/TechnicalBadges";
import type { DemoRequest } from "@/features/demo/demo-data";
import { formatBytes, formatClockTime, formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

export function NetworkTable({
  requests,
  selectedId,
  onSelect,
}: {
  requests: readonly DemoRequest[];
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
        className="w-full min-w-[700px] table-fixed border-collapse text-left"
        aria-label="Demo network requests"
        data-testid="network-table"
      >
        <colgroup>
          <col className="w-[66px]" />
          <col />
          <col className="w-[92px]" />
          <col className="w-[56px]" />
          <col className="w-[76px]" />
          <col className="w-[72px]" />
          <col className="w-[78px]" />
        </colgroup>
        <thead className="sticky top-0 z-10 bg-sidebar">
          <tr className="h-7 border-b border-border">
            {["Method", "Endpoint", "Status", "Type", "Duration", "Size", "Time"].map(
              (label, index) => (
                <th
                  key={label}
                  scope="col"
                  className={cn(
                    "h-7 whitespace-nowrap font-mono text-[10px] font-medium uppercase leading-[14px] tracking-[0.04em] text-muted",
                    index === 0 ? "pl-[10px] pr-2" : index === 6 ? "pr-3" : "pr-2",
                  )}
                >
                  {label}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {requests.map((request) => {
            const selected = request.id === selectedId;
            return (
              <tr
                key={request.id}
                data-request-id={request.id}
                tabIndex={0}
                aria-selected={selected}
                onClick={() => onSelect(request.id)}
                onKeyDown={(event) => handleRowKeyDown(event, request.id)}
                className={cn(
                  "h-[30px] cursor-pointer border-b border-border/60 text-[13px] outline-none last:border-b-0",
                  selected
                    ? "bg-surface-selected"
                    : "hover:bg-surface-hover focus-visible:bg-surface-hover",
                )}
              >
                <td
                  className={cn(
                    "h-[30px] truncate pl-[10px] pr-2 align-middle",
                    selected && "shadow-[inset_2px_0_0_var(--primary)]",
                  )}
                >
                  <MethodBadge method={request.method} />
                </td>
                <td className="h-[30px] truncate pr-2 align-middle" title={request.url}>
                  <span className="block truncate font-mono text-[11px] leading-4 text-foreground">
                    {request.path}
                  </span>
                </td>
                <td className="h-[30px] truncate pr-2 align-middle">
                  <RequestStatusBadge status={request.status} state={request.state} />
                </td>
                <td className="h-[30px] truncate pr-2 align-middle font-mono text-[11px] leading-4 text-secondary">
                  {request.type}
                </td>
                <td
                  className={cn(
                    "h-[30px] truncate pr-2 align-middle font-mono text-[11px] leading-4",
                    request.state === "failed" ? "text-error" : "text-secondary",
                  )}
                >
                  {formatDuration(request.durationMs)}
                </td>
                <td className="h-[30px] truncate pr-2 align-middle font-mono text-[11px] leading-4 text-secondary">
                  {formatBytes(request.responseSize)}
                </td>
                <td className="h-[30px] truncate pr-3 align-middle font-mono text-[11px] leading-4 text-muted">
                  {formatClockTime(request.startTime, false)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
