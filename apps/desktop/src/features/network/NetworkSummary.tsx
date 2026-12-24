import { ArrowDown, ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { formatBytes, formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface NetworkSummaryValues {
  total: number;
  failed: number;
  pending: number;
  averageDurationMs: number | null;
  transferredBytes: number;
}

export function NetworkSummary({
  summary,
  sourceLabel,
  unseenCount = 0,
  onShowUnseen,
}: {
  summary: NetworkSummaryValues;
  sourceLabel?: string;
  unseenCount?: number;
  onShowUnseen?: () => void;
}) {
  const [expanded, setExpanded] = useState(true);

  const metrics = [
    {
      label: "Total requests",
      value: String(summary.total),
      valueClass: "text-foreground",
    },
    {
      label: "Failed",
      value: String(summary.failed),
      valueClass: summary.failed > 0 ? "text-error" : "text-foreground",
    },
    {
      label: "Pending",
      value: String(summary.pending),
      valueClass: "text-foreground",
    },
    {
      label: "Avg response",
      value: formatDuration(summary.averageDurationMs),
      valueClass: "text-foreground",
    },
    {
      label: "Transferred",
      value: formatBytes(summary.transferredBytes),
      valueClass: "text-foreground",
    },
  ];

  if (!expanded) {
    return (
      <section
        aria-label="Request summary"
        className="flex h-[34px] shrink-0 items-center gap-3 border-b border-border bg-surface px-4"
      >
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] leading-4 text-secondary">
          {summary.total} requests · {summary.failed} failed · {summary.pending} pending · avg{" "}
          {formatDuration(summary.averageDurationMs)} · {formatBytes(summary.transferredBytes)}
        </span>
        {unseenCount > 0 && onShowUnseen ? (
          <button
            type="button"
            onClick={onShowUnseen}
            className="inline-flex h-[20px] shrink-0 items-center gap-1 rounded-[3px] border border-primary/40 bg-primary-muted px-1.5 font-mono text-[10px] leading-4 text-primary hover:border-primary"
          >
            <ArrowDown aria-hidden="true" className="size-3" />
            {unseenCount} new
          </button>
        ) : null}
        <button
          type="button"
          aria-expanded={false}
          aria-label="Expand request summary"
          title="Expand summary"
          onClick={() => setExpanded(true)}
          className="inline-flex size-[26px] shrink-0 items-center justify-center rounded-[4px] text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-foreground"
        >
          <ChevronDown aria-hidden="true" className="size-3.5" />
        </button>
      </section>
    );
  }

  return (
    <section
      aria-label="Request summary"
      className="flex h-[50px] shrink-0 items-center border-b border-border bg-surface px-4"
    >
      <div className="flex min-w-0 flex-1 items-center">
        {metrics.map((metric) => (
          <div key={metric.label} className="flex h-[34px] w-[132px] shrink-0 flex-col gap-px">
            <span className="font-sans text-[10px] font-medium uppercase leading-[13px] tracking-[0.07em] text-muted">
              {metric.label}
            </span>
            <span
              className={cn("font-display text-[16px] font-medium leading-5", metric.valueClass)}
            >
              {metric.value}
            </span>
          </div>
        ))}
      </div>
      {unseenCount > 0 && onShowUnseen ? (
        <button
          type="button"
          onClick={onShowUnseen}
          className="mr-2 inline-flex h-[24px] shrink-0 items-center gap-1 rounded-[3px] border border-primary/40 bg-primary-muted px-1.5 font-mono text-[10px] leading-4 text-primary transition-colors duration-150 hover:border-primary"
          title="Jump to newly captured requests"
        >
          <ArrowDown aria-hidden="true" className="size-3" />
          {unseenCount} new
        </button>
      ) : sourceLabel ? (
        <span className="hidden shrink-0 font-mono text-[10px] leading-[14px] text-muted xl:inline">
          {sourceLabel}
        </span>
      ) : null}
      <button
        type="button"
        aria-expanded={true}
        aria-label="Collapse request summary"
        title="Collapse summary"
        onClick={() => setExpanded(false)}
        className="ml-2 inline-flex size-[26px] shrink-0 items-center justify-center rounded-[4px] text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-foreground"
      >
        <ChevronUp aria-hidden="true" className="size-3.5" />
      </button>
    </section>
  );
}
