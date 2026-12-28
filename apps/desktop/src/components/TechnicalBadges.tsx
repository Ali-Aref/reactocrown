import { AlertTriangle, LoaderCircle } from "lucide-react";
import {
  HTTP_METHODS,
  LOG_LEVEL_SHORT_LABELS,
  httpMethodTone,
  httpStatusTone,
  type LogLevel,
  type RequestState,
  type StatusTone,
} from "@/lib/technical";
import { cn } from "@/lib/utils";

const LEVEL_TEXT: Record<LogLevel, string> = {
  error: "text-error",
  warning: "text-warning",
  info: "text-info",
  debug: "text-debug",
  trace: "text-trace",
};

const LEVEL_DOT: Record<LogLevel, string> = {
  error: "bg-error",
  warning: "bg-warning",
  info: "bg-info",
  debug: "bg-debug",
  trace: "bg-trace",
};

const LEVEL_TINT: Record<LogLevel, string> = {
  error: "tint-error",
  warning: "tint-warning",
  info: "tint-info",
  debug: "tint-debug",
  trace: "tint-muted",
};

const TONE_TEXT: Record<StatusTone, string> = {
  success: "text-success",
  info: "text-info",
  warning: "text-warning",
  error: "text-error",
  debug: "text-debug",
  neutral: "text-secondary",
  muted: "text-muted",
};

const TONE_TINT: Record<StatusTone, string> = {
  success: "tint-success text-success",
  info: "tint-info text-info",
  warning: "tint-warning text-warning",
  error: "tint-error text-error",
  debug: "tint-debug text-debug",
  neutral: "tint-muted text-secondary",
  muted: "tint-muted text-muted",
};

const TONE_DOT: Record<StatusTone, string> = {
  success: "bg-success",
  info: "bg-info",
  warning: "bg-warning",
  error: "bg-error",
  debug: "bg-debug",
  neutral: "bg-muted",
  muted: "bg-muted",
};

/** Log severity label used in the log table: lowercase short labels (warn, info, …). */
export function LevelBadge({
  level,
  variant = "plain",
  className,
}: {
  level: LogLevel;
  variant?: "plain" | "pill";
  className?: string;
}) {
  if (variant === "pill") {
    return (
      <span
        className={cn(
          "inline-flex h-[18px] items-center gap-1.5 rounded-[3px] px-1.5 font-mono text-[10px] font-medium uppercase leading-4 tracking-[0.03em]",
          LEVEL_TINT[level],
          LEVEL_TEXT[level],
          className,
        )}
      >
        {LOG_LEVEL_SHORT_LABELS[level]}
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-mono text-[11px] font-medium leading-4",
        LEVEL_TEXT[level],
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn("size-[5px] shrink-0 rounded-full", LEVEL_DOT[level])}
      />
      {LOG_LEVEL_SHORT_LABELS[level]}
    </span>
  );
}

export function MethodBadge({ method, className }: { method: string; className?: string }) {
  const known = (HTTP_METHODS as readonly string[]).includes(method);
  const tone = known ? httpMethodTone(method as (typeof HTTP_METHODS)[number]) : "neutral";
  return (
    <span
      className={cn(
        "inline-flex items-center font-mono text-[11px] font-semibold leading-4 tracking-[0.02em]",
        TONE_TEXT[tone],
        className,
      )}
    >
      {method}
    </span>
  );
}

/** Request state/status label; plain for dense tables, pill for the inspector summary. */
export function RequestStatusBadge({
  status,
  state,
  transport = null,
  variant = "plain",
  className,
}: {
  status: number | null;
  state: RequestState;
  transport?: string | null;
  variant?: "plain" | "pill";
  className?: string;
}) {
  const isWebSocket = transport === "websocket";
  const isPending = state === "pending";
  const isOpen = state === "open";
  const isFailed = state === "failed";
  const isInterrupted = state === "interrupted";
  const isCancelled =
    !isWebSocket &&
    (state === "cancelled" || (status === null && !isPending && !isFailed && !isInterrupted));
  const tone: StatusTone = isPending
    ? "muted"
    : isOpen
      ? "success"
      : isFailed
        ? "error"
        : isInterrupted
          ? "warning"
          : isWebSocket
            ? "muted"
            : isCancelled || status === null
              ? "muted"
              : httpStatusTone(status);
  const label = isWebSocket
    ? isPending
      ? "Connecting"
      : isOpen
        ? "Open"
        : isFailed
          ? "Failed"
          : isInterrupted
            ? "Interrupted"
            : state === "cancelled"
              ? "Cancelled"
              : "Closed"
    : isPending
      ? "Pending"
      : isFailed
        ? "Failed"
        : isInterrupted
          ? "Interrupted"
          : isCancelled
            ? "Cancelled"
            : String(status ?? "—");

  if (variant === "pill") {
    return (
      <span
        className={cn(
          "inline-flex h-[18px] items-center gap-1 rounded-[3px] px-1.5 font-mono text-[10px] font-medium uppercase leading-4 tracking-[0.03em]",
          TONE_TINT[tone],
          className,
        )}
      >
        {isFailed ? <AlertTriangle aria-hidden="true" className="size-3" /> : null}
        {isPending ? (
          <LoaderCircle aria-hidden="true" className="size-3 motion-safe:animate-spin" />
        ) : null}
        {label}
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-mono text-[11px] font-medium leading-4",
        TONE_TEXT[tone],
        className,
      )}
    >
      {isPending ? (
        <LoaderCircle aria-hidden="true" className="size-3 shrink-0 motion-safe:animate-spin" />
      ) : isFailed ? (
        <AlertTriangle aria-hidden="true" className="size-3 shrink-0" />
      ) : (
        <span
          aria-hidden="true"
          className={cn("size-[5px] shrink-0 rounded-full", TONE_DOT[tone])}
        />
      )}
      {label}
    </span>
  );
}
