import { AlertTriangle, Copy, LoaderCircle, RotateCw } from "lucide-react";
import { FieldList } from "@/components/FieldList";
import { JsonView } from "@/components/JsonView";
import { LevelBadge } from "@/components/TechnicalBadges";
import { Button } from "@/components/ui/button";
import type { LogDetail as LogDetailRecord, LogSessionSummary } from "@/features/logs/log-types";
import { sessionDeviceLabel } from "@/features/devices/device-context";
import { formatFullTimestampMs } from "@/features/logs/log-format";
import { copyText } from "@/lib/clipboard";

const SECTION_LABEL =
  "font-mono text-[10px] font-medium uppercase leading-[14px] tracking-[0.07em] text-muted";

function detailStructuredValue(args: unknown): unknown {
  if (Array.isArray(args)) {
    return args.length === 1 ? args[0] : args;
  }
  return args;
}

export function LogDetail({
  detail,
  loading,
  error,
  onRetry,
  session,
  isDemo,
}: {
  detail: LogDetailRecord | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  session: LogSessionSummary | null;
  isDemo: boolean;
}) {
  if (loading) {
    return (
      <div className="flex items-center gap-2 px-3 py-4 font-mono text-[11px] leading-4 text-muted">
        <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
        Loading full log from local storage…
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="m-3 flex flex-col gap-2 rounded-[4px] border border-error/40 bg-surface p-3"
      >
        <div className="flex items-center gap-2 text-[12px] font-semibold text-error">
          <AlertTriangle aria-hidden="true" className="size-4" />
          Log detail could not be loaded
        </div>
        <p className="text-[11px] leading-4 text-secondary">{error}</p>
        <div>
          <Button variant="secondary" size="xs" onClick={onRetry} className="gap-1.5">
            <RotateCw aria-hidden="true" className="size-3" />
            Retry
          </Button>
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <p className="px-3 py-4 text-[11px] leading-4 text-muted">
        Select a log row to inspect its full message, structured data and stack trace.
      </p>
    );
  }

  const stackLines = detail.stack?.split("\n") ?? [];
  const structured = detailStructuredValue(detail.args);
  const hasStructured =
    detail.args !== null &&
    detail.args !== undefined &&
    !(Array.isArray(detail.args) && detail.args.length === 0);
  const deviceLabel = isDemo
    ? "Pixel 8 Emulator (fictional)"
    : `${session ? sessionDeviceLabel(session) : "Not reported"}${session?.platform ? ` · ${session.platform}` : ""}`;
  const appLabel = isDemo
    ? "Ledger Lantern (Demo)"
    : `${session?.appName ?? "Not reported"}${session?.appVersion ? ` ${session.appVersion}` : ""}`;

  return (
    <div className="flex flex-col gap-3 px-3 pb-2 pt-3">
      <div className="flex items-center gap-2">
        <LevelBadge level={detail.level} variant="pill" />
        <span className="min-w-0 truncate font-mono text-[11px] leading-4 text-secondary">
          {formatFullTimestampMs(detail.timestampMs)}
        </span>
        <span className="ml-auto shrink-0 font-mono text-[10px] leading-[14px] text-muted">
          Seq #{detail.id}
        </span>
      </div>

      <section className="flex flex-col gap-1.5 border-t border-border pt-3">
        <div className="flex items-center gap-2">
          <h3 className={SECTION_LABEL}>Message</h3>
          {detail.messageTruncated ? (
            <span className="rounded-[3px] border border-warning/40 px-1 font-mono text-[10px] leading-4 text-warning">
              truncated at capture
            </span>
          ) : null}
        </div>
        <p className="whitespace-pre-wrap break-words text-[13px] leading-5 text-foreground">
          {detail.message}
        </p>
      </section>

      <section className="flex flex-col gap-1.5 border-t border-border pt-3">
        <h3 className={SECTION_LABEL}>Source</h3>
        <FieldList
          style="inspector"
          align="right"
          fields={[
            { label: "Source", value: detail.source ?? "Not reported" },
            { label: "Level", value: detail.level },
            { label: "Device", value: deviceLabel },
            { label: "Application", value: appLabel },
            {
              label: "Session",
              value: isDemo ? "Demo fixture (fictional)" : detail.sessionId,
            },
            { label: "Timestamp", value: formatFullTimestampMs(detail.timestampMs) },
            ...(detail.receivedAtMs !== detail.timestampMs && !isDemo
              ? [{ label: "Received", value: formatFullTimestampMs(detail.receivedAtMs) }]
              : []),
          ]}
        />
      </section>

      <section className="flex flex-col gap-1.5 border-t border-border pt-3">
        <div className="flex items-center gap-2">
          <h3 className={SECTION_LABEL}>Stack trace</h3>
          {detail.stackTruncated ? (
            <span className="rounded-[3px] border border-warning/40 px-1 font-mono text-[10px] leading-4 text-warning">
              truncated
            </span>
          ) : null}
          {detail.stack ? (
            <button
              type="button"
              aria-label="Copy stack trace inline"
              title="Copy stack trace"
              onClick={() => {
                void copyText(detail.stack ?? "", "Stack trace");
              }}
              className="ml-auto inline-flex size-5 items-center justify-center rounded-[3px] text-muted hover:bg-surface-hover hover:text-foreground"
            >
              <Copy aria-hidden="true" className="size-3" />
            </button>
          ) : null}
        </div>
        {detail.stack ? (
          <pre className="overflow-auto whitespace-pre-wrap break-words rounded-[4px] border border-border bg-background p-2.5 font-mono text-[11px] leading-[18px]">
            <span className="block text-error">{stackLines[0]}</span>
            <span className="block text-secondary">{stackLines.slice(1).join("\n")}</span>
          </pre>
        ) : (
          <p className="text-[11px] leading-4 text-muted">
            No stack trace was captured for this log.
          </p>
        )}
      </section>

      <section className="flex flex-col gap-1.5 border-t border-border pt-3">
        <div className="flex items-center gap-2">
          <h3 className={SECTION_LABEL}>Structured data</h3>
          {detail.argsTruncated ? (
            <span className="rounded-[3px] border border-warning/40 px-1 font-mono text-[10px] leading-4 text-warning">
              truncated to storage limit
            </span>
          ) : null}
          {hasStructured ? (
            <button
              type="button"
              aria-label="Copy structured data inline"
              title="Copy structured data"
              onClick={() => {
                void copyText(JSON.stringify(structured, null, 2), "JSON");
              }}
              className="ml-auto inline-flex size-5 items-center justify-center rounded-[3px] text-muted hover:bg-surface-hover hover:text-foreground"
            >
              <Copy aria-hidden="true" className="size-3" />
            </button>
          ) : null}
        </div>
        {hasStructured ? (
          <JsonView value={structured} />
        ) : (
          <p className="text-[11px] leading-4 text-muted">
            No structured arguments were attached to this log.
          </p>
        )}
      </section>
    </div>
  );
}

export function LogDetailFooter({
  detail,
  loading,
}: {
  detail: LogDetailRecord | null;
  loading: boolean;
}) {
  const structuredValue = detail ? detailStructuredValue(detail.args) : null;
  const hasStructured =
    detail !== null &&
    detail.args !== null &&
    detail.args !== undefined &&
    !(Array.isArray(detail.args) && detail.args.length === 0);
  const disabled = loading || detail === null;

  return (
    <>
      <Button
        variant="outline"
        size="xs"
        disabled={disabled}
        onClick={() => {
          if (detail) {
            void copyText(detail.message, "Message");
          }
        }}
      >
        <Copy aria-hidden="true" className="size-3" />
        Copy message
      </Button>
      <Button
        variant="outline"
        size="xs"
        disabled={disabled || !detail?.stack}
        title={detail?.stack ? "Copy stack trace" : "No stack trace was captured."}
        onClick={() => {
          if (detail?.stack) {
            void copyText(detail.stack, "Stack trace");
          }
        }}
      >
        <Copy aria-hidden="true" className="size-3" />
        Copy stack
      </Button>
      <Button
        variant="outline"
        size="xs"
        disabled={disabled || !hasStructured}
        title={hasStructured ? "Copy structured data" : "No structured data was captured."}
        onClick={() => {
          if (hasStructured) {
            void copyText(JSON.stringify(structuredValue, null, 2), "JSON");
          }
        }}
      >
        <Copy aria-hidden="true" className="size-3" />
        JSON
      </Button>
    </>
  );
}
