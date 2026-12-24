import type { ReactNode } from "react";
import { formatClockFromMs } from "@/features/connection/connection-view";
import type {
  ActivityBucket,
  HttpStatusCounts,
  OverviewLogLevels,
} from "@/features/overview/overview-types";
import { formatCompactCount, statusDistributionItems } from "@/features/overview/overview-format";
import type { LogLevel } from "@/lib/technical";
import { cn } from "@/lib/utils";

const CHART_CARD = "flex flex-col gap-2.5 rounded-[4px] border border-border bg-surface p-3";

export function ChartCard({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={CHART_CARD}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[13px] font-semibold leading-5 text-foreground">{title}</h2>
          {description ? (
            <p className="mt-0.5 text-[11px] leading-4 text-muted">{description}</p>
          ) : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function MetricPanel({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex min-w-0 flex-col gap-1 rounded-[4px] border border-border bg-surface px-3 py-2.5"
    >
      <dt className="font-mono text-[10px] font-medium uppercase leading-4 tracking-[0.05em] text-muted">
        {label}
      </dt>
      <dd className="font-display text-[20px] font-semibold leading-[26px] tracking-[0.01em] text-foreground">
        {value}
      </dd>
      {hint ? <span className="truncate text-[11px] leading-4 text-muted">{hint}</span> : null}
    </div>
  );
}

export function RequestActivityChart({ activity }: { activity: readonly ActivityBucket[] }) {
  const max = activity.reduce((highest, bucket) => Math.max(highest, bucket.network), 0);
  const total = activity.reduce((sum, bucket) => sum + bucket.network, 0);
  const first = activity[0];
  const last = activity[activity.length - 1];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 font-mono text-[10px] leading-4 text-muted">
        <span>
          {formatCompactCount(total)} request{total === 1 ? "" : "s"} in window
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-[6px] rounded-[1px] bg-primary" />
          Requests / minute
        </span>
      </div>
      {activity.length === 0 || max === 0 ? (
        <div className="flex h-[96px] items-center justify-center rounded-[3px] border border-dashed border-border bg-background px-3 text-center font-mono text-[10px] leading-4 text-muted">
          No network activity captured in this activity window.
        </div>
      ) : (
        <>
          <div
            role="img"
            aria-label={`Request activity graph: ${total} network request${total === 1 ? "" : "s"} across ${activity.length} one-minute buckets, peak ${max} per minute`}
            className="flex h-[96px] items-end gap-[2px] rounded-[3px] border border-border bg-background px-2 pb-1.5 pt-2"
          >
            {activity.map((bucket) => {
              const height = max > 0 ? Math.max(2, Math.round((bucket.network / max) * 100)) : 0;
              return (
                <div
                  key={bucket.startMs}
                  title={`${formatClockFromMs(bucket.startMs)} · ${bucket.network} request${
                    bucket.network === 1 ? "" : "s"
                  } · ${bucket.logs} log${bucket.logs === 1 ? "" : "s"}`}
                  className="flex h-full min-w-0 flex-1 items-end"
                >
                  <div
                    className={cn(
                      "w-full rounded-[1px] transition-[height] duration-150",
                      bucket.network > 0 ? "bg-primary" : "bg-border",
                    )}
                    style={{ height: bucket.network > 0 ? `${height}%` : "2px" }}
                  />
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between font-mono text-[9px] leading-3 text-muted">
            <span>{first ? formatClockFromMs(first.startMs) : "—"}</span>
            <span>1 min buckets</span>
            <span>{last ? formatClockFromMs(last.endMs) : "—"}</span>
          </div>
        </>
      )}
    </div>
  );
}

const LEVEL_ROWS: ReadonlyArray<{
  level: LogLevel;
  label: string;
  bar: string;
  text: string;
}> = [
  { level: "error", label: "Error", bar: "bg-error", text: "text-error" },
  { level: "warning", label: "Warning", bar: "bg-warning", text: "text-warning" },
  { level: "info", label: "Info", bar: "bg-info", text: "text-info" },
  { level: "debug", label: "Debug", bar: "bg-debug", text: "text-debug" },
  { level: "trace", label: "Trace", bar: "bg-trace", text: "text-trace" },
];

export function SeverityDistributionChart({
  levels,
  total,
}: {
  levels: OverviewLogLevels;
  total: number;
}) {
  const max = Math.max(levels.error, levels.warning, levels.info, levels.debug, levels.trace, 1);
  return (
    <div className="flex flex-col gap-2">
      {total === 0 ? (
        <div className="flex h-[96px] items-center justify-center rounded-[3px] border border-dashed border-border bg-background px-3 text-center font-mono text-[10px] leading-4 text-muted">
          No logs captured in this session.
        </div>
      ) : (
        <div
          className="flex flex-col gap-2"
          role="img"
          aria-label={`Error and warning distribution: ${levels.error} errors, ${levels.warning} warnings, ${levels.info} info, ${levels.debug} debug, ${levels.trace} trace`}
        >
          {LEVEL_ROWS.map((row) => {
            const count = levels[row.level];
            const width = Math.max(count > 0 ? 4 : 0, Math.round((count / max) * 100));
            return (
              <div
                key={row.level}
                className="grid grid-cols-[58px_minmax(0,1fr)_42px] items-center gap-2"
              >
                <span className={cn("font-mono text-[10px] leading-4", row.text)}>{row.label}</span>
                <div className="h-[6px] overflow-hidden rounded-[1px] bg-surface-elevated">
                  <div
                    className={cn("h-full rounded-[1px]", row.bar)}
                    style={{ width: `${width}%` }}
                  />
                </div>
                <span className="text-right font-mono text-[10px] leading-4 text-secondary">
                  {formatCompactCount(count)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const STATUS_BAR_CLASS: Record<string, string> = {
  success: "bg-success",
  info: "bg-info",
  warning: "bg-warning",
  error: "bg-error",
  muted: "bg-muted",
  neutral: "bg-border-strong",
};

const STATUS_DOT_CLASS: Record<string, string> = {
  success: "bg-success",
  info: "bg-info",
  warning: "bg-warning",
  error: "bg-error",
  muted: "bg-muted",
  neutral: "bg-border-strong",
};

export function HttpStatusChart({ counts, total }: { counts: HttpStatusCounts; total: number }) {
  const items = statusDistributionItems(counts);
  if (total === 0 || items.length === 0) {
    return (
      <div className="flex h-[96px] items-center justify-center rounded-[3px] border border-dashed border-border bg-background px-3 text-center font-mono text-[10px] leading-4 text-muted">
        No network requests captured in this session.
      </div>
    );
  }
  const summary = items.map((item) => `${item.label} ${item.count}`).join(", ");
  return (
    <div className="flex flex-col gap-2.5">
      <div
        role="img"
        aria-label={`HTTP status distribution: ${summary}`}
        className="flex h-[10px] overflow-hidden rounded-[2px] bg-surface-elevated"
      >
        {items.map((item) => (
          <div
            key={item.key}
            title={`${item.label} · ${item.count}`}
            className={STATUS_BAR_CLASS[item.tone]}
            style={{ width: `${(item.count / total) * 100}%` }}
          />
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-3">
        {items.map((item) => (
          <li
            key={item.key}
            className="flex min-w-0 items-center gap-1.5 font-mono text-[10px] leading-4 text-secondary"
          >
            <span
              aria-hidden="true"
              className={cn("size-[6px] shrink-0 rounded-[1px]", STATUS_DOT_CLASS[item.tone])}
            />
            <span className="truncate text-muted">{item.label}</span>
            <span className="ml-auto text-foreground">{formatCompactCount(item.count)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
