import {
  AlertCircle,
  Copy,
  Download,
  LoaderCircle,
  RotateCw,
  Search,
  Terminal,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { FieldList } from "@/components/FieldList";
import { JsonView } from "@/components/JsonView";
import { Input } from "@/components/ui/input";
import { MethodBadge, RequestStatusBadge } from "@/components/TechnicalBadges";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  bodyOmittedMessage,
  buildCurl,
  formatNetworkStatus,
  formatNetworkTimestamp,
  networkStateLabel,
  parseQueryParams,
} from "@/features/network/network-format";
import type { NetworkBody, NetworkDetail } from "@/features/network/network-types";
import { usePreferencesStore } from "@/app/preferences-store";
import { copyText } from "@/lib/clipboard";
import { highlightText } from "@/lib/highlight";
import { formatBytes, formatDuration } from "@/lib/format";
import { httpStatusTone, type StatusTone } from "@/lib/technical";
import { cn } from "@/lib/utils";

const SECTION_LABEL =
  "font-mono text-[10px] font-medium uppercase leading-[14px] tracking-[0.07em] text-muted";

const STATUS_TONE_CLASS: Record<StatusTone, string> = {
  success: "text-success",
  info: "text-info",
  warning: "text-warning",
  error: "text-error",
  debug: "text-debug",
  neutral: "text-secondary",
  muted: "text-muted",
};

function completionLabel(detail: NetworkDetail): string {
  if (detail.state === "pending") {
    return "Still pending";
  }
  if (detail.completedAtMs === null) {
    switch (detail.state) {
      case "failed":
        return "Failed";
      case "cancelled":
        return "Cancelled";
      case "interrupted":
        return "Interrupted";
      default:
        return "Not completed";
    }
  }
  const prefix =
    detail.state === "failed"
      ? "Failed"
      : detail.state === "cancelled"
        ? "Cancelled"
        : detail.state === "interrupted"
          ? "Interrupted"
          : "Completed";
  return `${prefix} ${formatNetworkTimestamp(detail.completedAtMs)}`;
}

function completedFieldValue(detail: NetworkDetail): string {
  if (detail.state === "pending") {
    return "Still pending";
  }
  if (detail.completedAtMs === null) {
    return networkStateLabel(detail.state);
  }
  return formatNetworkTimestamp(detail.completedAtMs);
}

interface RequestIssue {
  tone: "warning" | "error";
  title: string;
  body: string;
}

function getRequestIssue(detail: NetworkDetail): RequestIssue | null {
  if (detail.state === "failed") {
    return {
      tone: "error",
      title: detail.statusCode !== null ? `HTTP ${detail.statusCode}` : "Request failed",
      body:
        detail.errorMessage ??
        detail.statusText ??
        "The request failed before a response was received.",
    };
  }
  if (detail.state === "interrupted") {
    return {
      tone: "warning",
      title: "Request interrupted",
      body: detail.errorMessage ?? "The session disconnected before the request completed.",
    };
  }
  if (detail.state === "cancelled") {
    return {
      tone: "warning",
      title: "Request cancelled",
      body: detail.errorMessage ?? "The request was cancelled before a response was received.",
    };
  }
  if (detail.statusCode === null) {
    return null;
  }
  if (detail.statusCode >= 500) {
    return {
      tone: "error",
      title: `HTTP ${detail.statusCode}`,
      body:
        detail.errorMessage ??
        detail.statusText ??
        `The server returned HTTP ${detail.statusCode}.`,
    };
  }
  if (detail.statusCode >= 400) {
    return {
      tone: "warning",
      title: `HTTP ${detail.statusCode}`,
      body:
        detail.errorMessage ??
        detail.statusText ??
        `The server returned HTTP ${detail.statusCode}.`,
    };
  }
  return null;
}

function statusValueClass(detail: NetworkDetail): string {
  if (detail.state === "failed") {
    return "text-error";
  }
  if (detail.state === "cancelled" || detail.state === "pending") {
    return "text-secondary";
  }
  if (detail.state === "interrupted") {
    return "text-warning";
  }
  if (detail.statusCode === null) {
    return "text-secondary";
  }
  return STATUS_TONE_CLASS[httpStatusTone(detail.statusCode)];
}

function HeaderSection({
  title,
  headers,
  emptyMessage,
}: {
  title: string;
  headers: Record<string, string> | null;
  emptyMessage: string;
}) {
  const entries = headers ? Object.entries(headers) : [];
  const redactedCount = entries.filter(([, value]) => value.includes("[redacted")).length;
  const revealSensitiveValues = usePreferencesStore(
    (state) => state.preferences.revealSensitiveValues,
  );
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <h3 className={SECTION_LABEL}>{title}</h3>
        {redactedCount > 0 ? (
          <span className="rounded-[3px] border border-warning/40 px-1 font-mono text-[10px] leading-4 text-warning">
            {redactedCount} redacted
          </span>
        ) : null}
      </div>
      {entries.length === 0 ? (
        <p className="rounded-[4px] border border-border bg-background px-3 py-2 font-mono text-[11px] leading-4 text-muted">
          {emptyMessage}
        </p>
      ) : (
        <div className="flex flex-col gap-1 rounded-[4px] border border-border bg-background px-3 py-2">
          {entries.map(([key, value]) => (
            <div
              key={key}
              className="flex items-start justify-between gap-3 font-mono text-[11px] leading-4"
            >
              <span className="shrink-0 text-muted">{key}</span>
              <span
                className={cn(
                  "min-w-0 break-all text-right",
                  value.includes("[redacted") ? "text-warning" : "text-secondary",
                )}
              >
                {value}
              </span>
            </div>
          ))}
        </div>
      )}
      {redactedCount > 0 ? (
        <p className="text-[11px] leading-4 text-muted">
          {revealSensitiveValues
            ? "Values marked [redacted] were captured while Show sensitive values was off and cannot be restored. Redaction is best-effort and not a guarantee against every secret pattern."
            : "Sensitive values are masked because Show sensitive values is off. Redaction is best-effort and not a guarantee against every secret pattern."}
        </p>
      ) : null}
    </section>
  );
}

function rawBodyText(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return "[Value could not be serialized for preview]";
  }
}

function countTextMatches(text: string, query: string): number {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return 0;
  }
  const haystack = text.toLowerCase();
  let count = 0;
  let index = 0;
  while ((index = haystack.indexOf(needle, index)) !== -1) {
    count += 1;
    index += needle.length;
  }
  return count;
}

function PayloadViewer({
  title,
  body,
  omittedMessage,
  truncatedMessage,
  copyLabel,
  copyName,
  searchLabel,
}: {
  title: string;
  body: NetworkBody | null;
  omittedMessage: string;
  truncatedMessage: string;
  copyLabel: string;
  copyName: string;
  searchLabel: string;
}) {
  const [view, setView] = useState<"json" | "raw">("json");
  const [search, setSearch] = useState("");
  const [activeMatch, setActiveMatch] = useState({ index: -1, nonce: 0 });
  const viewerRef = useRef<HTMLDivElement>(null);
  const bodyText = body ? rawBodyText(body.value) : "";
  const query = search.trim();
  const matchCount = query.length > 0 ? countTextMatches(bodyText, query) : 0;

  useEffect(() => {
    const root = viewerRef.current;
    if (!root) {
      return;
    }
    root.querySelectorAll<HTMLElement>("mark[data-highlight-match]").forEach((mark, index) => {
      if (index === activeMatch.index) {
        mark.dataset.active = "true";
        mark.scrollIntoView({ block: "center" });
      } else {
        delete mark.dataset.active;
      }
    });
  }, [activeMatch, query, view, bodyText]);

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") {
      return;
    }
    const total = viewerRef.current?.querySelectorAll("mark[data-highlight-match]").length ?? 0;
    if (total === 0) {
      return;
    }
    event.preventDefault();
    const delta = event.shiftKey ? -1 : 1;
    setActiveMatch((current) => ({
      index:
        current.index < 0 ? (delta > 0 ? 0 : total - 1) : (current.index + delta + total) % total,
      nonce: current.nonce + 1,
    }));
  }

  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <h3 className={SECTION_LABEL}>{title}</h3>
        {body?.truncated ? (
          <span className="rounded-[3px] border border-warning/40 px-1 font-mono text-[10px] leading-4 text-warning">
            truncated at capture limit
          </span>
        ) : null}
        <span className="min-w-0 flex-1" />
        {body ? (
          <>
            <div className="relative w-[180px]">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted"
              />
              <Input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setActiveMatch({ index: -1, nonce: 0 });
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search payload…"
                aria-label={searchLabel}
                className="h-[26px] pl-7 font-mono text-[11px]"
              />
            </div>
            {query.length > 0 ? (
              <span
                aria-live="polite"
                className={cn(
                  "shrink-0 font-mono text-[10px] leading-4",
                  matchCount > 0 ? "text-secondary" : "text-warning",
                )}
              >
                {matchCount > 0
                  ? `${matchCount} ${matchCount === 1 ? "match" : "matches"}`
                  : "No matches"}
              </span>
            ) : null}
            <Button
              variant="outline"
              size="xs"
              onClick={() => void copyText(bodyText, copyName)}
              className="gap-1"
            >
              <Copy aria-hidden="true" className="size-3" />
              {copyLabel}
            </Button>
            <div
              role="group"
              aria-label={`${title} view mode`}
              className="flex shrink-0 items-center gap-0.5 rounded-[4px] border border-border bg-background p-0.5"
            >
              {(["json", "raw"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={view === mode}
                  onClick={() => {
                    setView(mode);
                    setActiveMatch({ index: -1, nonce: 0 });
                  }}
                  className={cn(
                    "h-[22px] rounded-[3px] px-2 font-mono text-[10px] uppercase leading-4 transition-colors duration-150",
                    view === mode
                      ? "bg-surface-selected text-foreground"
                      : "text-muted hover:text-secondary",
                  )}
                >
                  {mode}
                </button>
              ))}
            </div>
          </>
        ) : null}
      </div>
      {body ? (
        <>
          <div ref={viewerRef}>
            {view === "json" ? (
              <JsonView value={body.value} highlight={query} />
            ) : (
              <pre className="overflow-auto whitespace-pre-wrap break-words rounded-[4px] border border-border bg-background p-2.5 font-mono text-[11px] leading-[18px] text-secondary">
                {highlightText(bodyText, query, "raw-payload")}
              </pre>
            )}
          </div>
          {body.truncated ? (
            <p className="rounded-[4px] border border-border px-3 py-2 text-[11px] leading-4 text-secondary tint-warning">
              {truncatedMessage}
            </p>
          ) : null}
        </>
      ) : (
        <p className="rounded-[4px] border border-border bg-background px-3 py-2.5 text-[11px] leading-4 text-muted">
          {omittedMessage}
        </p>
      )}
    </section>
  );
}

function QueryParameters({ url }: { url: string }) {
  const params = parseQueryParams(url);
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className={SECTION_LABEL}>Query parameters</h3>
      {params.length === 0 ? (
        <p className="rounded-[4px] border border-border bg-background px-3 py-2 text-[11px] leading-4 text-muted">
          No query parameters are present in the captured URL.
        </p>
      ) : (
        <div className="flex flex-col gap-1 rounded-[4px] border border-border bg-background px-3 py-2">
          {params.map((param, index) => (
            <div
              key={`${param.key}-${index}`}
              className="flex items-start justify-between gap-3 font-mono text-[11px] leading-4"
            >
              <span className="shrink-0 text-muted">{param.key}</span>
              <span className="min-w-0 break-all text-right text-secondary">{param.value}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function RequestDetail({
  detail,
  loading,
  error,
  onRetry,
}: {
  detail: NetworkDetail | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  if (loading) {
    return (
      <div className="flex items-center gap-2 px-3 py-4 font-mono text-[11px] leading-4 text-muted">
        <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
        Loading request details from local storage…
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
          <AlertCircle aria-hidden="true" className="size-4" />
          Request detail could not be loaded
        </div>
        <p className="text-[11px] leading-4 text-secondary">{error}</p>
        {onRetry ? (
          <div>
            <Button variant="secondary" size="xs" onClick={onRetry} className="gap-1.5">
              <RotateCw aria-hidden="true" className="size-3" />
              Retry
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  if (!detail) {
    return (
      <p className="px-3 py-4 text-[11px] leading-4 text-muted">
        Select a request row to inspect its headers, payload, response and timing.
      </p>
    );
  }

  const issue = getRequestIssue(detail);
  const statusText = formatNetworkStatus(detail);
  const responseOmittedMessage = detail.responseBodyOmitted
    ? bodyOmittedMessage(detail.responseBodyOmitted, "response", detail)
    : (detail.responseBodyUnavailable ?? null);
  const requestBodyOmittedMessage = detail.requestBodyOmitted
    ? bodyOmittedMessage(detail.requestBodyOmitted, "request")
    : null;
  const timing = detail.timing ?? null;
  const hasTimingValues =
    timing !== null &&
    [timing.dnsMs, timing.connectMs, timing.tlsMs, timing.waitingMs, timing.downloadMs].some(
      (value) => typeof value === "number",
    );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-1 border-b border-border px-3 py-2">
        <div className="flex items-center gap-2">
          {detail.method ? (
            <MethodBadge method={detail.method} />
          ) : (
            <span className="font-mono text-[11px] font-semibold text-muted">—</span>
          )}
          <RequestStatusBadge status={detail.statusCode} state={detail.state} variant="pill" />
          <span
            className={cn(
              "font-mono text-[11px] leading-4 text-secondary",
              (detail.state === "failed" || detail.state === "interrupted") && "text-error",
            )}
          >
            {formatDuration(detail.durationMs)}
          </span>
          <span className="ml-auto font-mono text-[10px] leading-[14px] text-muted">
            {formatBytes(detail.responseSizeBytes)}
          </span>
        </div>
        <div className="break-all font-mono text-[11px] leading-4 text-secondary">
          {detail.url || "Request URL was not reported."}
        </div>
        <div className="flex items-center gap-1.5 font-mono text-[10px] leading-[14px] text-muted">
          <span>{detail.transport ?? "transport not reported"}</span>
          <span aria-hidden="true">·</span>
          <span>Started {formatNetworkTimestamp(detail.startedAtMs)}</span>
          <span className="ml-auto hidden truncate text-right lg:inline">
            {completionLabel(detail)}
          </span>
        </div>
      </div>

      <Tabs defaultValue="overview" className="min-h-0 flex-1">
        <TabsList className="bg-surface">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="headers">Headers</TabsTrigger>
          <TabsTrigger value="payload">Payload</TabsTrigger>
          <TabsTrigger value="response">Response</TabsTrigger>
          <TabsTrigger value="timing">Timing</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <div className="flex flex-col gap-2.5 px-3 pb-2 pt-2">
            <FieldList
              style="inspector"
              align="right"
              fields={[
                {
                  label: "Request URL",
                  value: (
                    <span className="break-all text-[10.5px]">{detail.url || "Not reported"}</span>
                  ),
                },
                { label: "Method", value: detail.method ?? "Not reported" },
                {
                  label: "Status",
                  value: (
                    <span className={statusValueClass(detail)}>
                      {statusText}
                      {detail.statusText ? ` ${detail.statusText}` : ""}
                    </span>
                  ),
                },
                { label: "Duration", value: formatDuration(detail.durationMs) },
                {
                  label: "Request size",
                  value:
                    detail.requestSizeBytes !== null
                      ? formatBytes(detail.requestSizeBytes)
                      : "Not reported",
                },
                {
                  label: "Response size",
                  value:
                    detail.responseSizeBytes !== null
                      ? formatBytes(detail.responseSizeBytes)
                      : "Not reported",
                },
                { label: "Started", value: formatNetworkTimestamp(detail.startedAtMs) },
                {
                  label: detail.state === "success" ? "Completed" : "Ended",
                  value: completedFieldValue(detail),
                },
                { label: "State", value: networkStateLabel(detail.state) },
                { label: "Transport", value: detail.transport ?? "Not reported" },
                { label: "Request ID", value: detail.requestId },
              ]}
            />
            {issue ? (
              <div
                className={cn(
                  "flex flex-col gap-1.5 rounded-[4px] border px-3 py-2.5",
                  issue.tone === "warning" ? "tint-warning" : "tint-error",
                )}
              >
                <div
                  className={cn(
                    "flex items-center gap-2 text-[12px] font-semibold leading-4",
                    issue.tone === "warning" ? "text-warning" : "text-error",
                  )}
                >
                  <AlertCircle aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{issue.title}</span>
                </div>
                <p
                  className={cn(
                    "text-[11px] leading-4",
                    issue.tone === "warning" ? "text-secondary" : "text-error",
                  )}
                >
                  {issue.body}
                </p>
              </div>
            ) : null}
          </div>
        </TabsContent>

        <TabsContent value="headers">
          <div className="flex flex-col gap-3 px-3 pb-2 pt-2">
            <HeaderSection
              title="Request headers"
              headers={detail.requestHeaders}
              emptyMessage="No request headers were captured."
            />
            <HeaderSection
              title="Response headers"
              headers={detail.responseHeaders}
              emptyMessage="No response headers were captured."
            />
          </div>
        </TabsContent>

        <TabsContent value="payload">
          <div className="flex flex-col gap-3 px-3 pb-2 pt-2">
            <QueryParameters url={detail.url} />
            <PayloadViewer
              title="Request body"
              body={detail.requestBody}
              omittedMessage={requestBodyOmittedMessage ?? "No request body was captured."}
              truncatedMessage="Request body was truncated at the configured capture limit. The app sent its original body."
              copyLabel="Copy request payload"
              copyName="Request payload"
              searchLabel="Search request payload"
            />
          </div>
        </TabsContent>

        <TabsContent value="response">
          <div className="flex flex-col gap-2.5 px-3 pb-2 pt-2">
            <PayloadViewer
              title="Response body"
              body={detail.responseBody}
              omittedMessage={
                responseOmittedMessage ??
                detail.errorMessage ??
                (detail.state === "pending"
                  ? "The request is still pending; no response has been received."
                  : "No response body was captured.")
              }
              truncatedMessage="Response body exceeded the capture limit and was truncated for inspection. The app received its full original response."
              copyLabel="Copy response payload"
              copyName="Response payload"
              searchLabel="Search response payload"
            />
            {detail.responseNote ? (
              <p className="rounded-[4px] border px-3 py-2 text-[11px] leading-4 text-secondary tint-warning">
                {detail.responseNote}
              </p>
            ) : null}
            {detail.errorMessage && detail.responseBody === null ? (
              <div
                className={cn(
                  "flex items-start gap-2 rounded-[4px] border px-3 py-2 text-[11px] leading-4",
                  detail.state === "failed"
                    ? "tint-error text-error"
                    : "tint-warning text-secondary",
                )}
              >
                <AlertCircle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{detail.errorMessage}</span>
              </div>
            ) : null}
          </div>
        </TabsContent>

        <TabsContent value="timing">
          <div className="flex flex-col gap-2.5 px-3 pb-2 pt-2">
            <FieldList
              style="inspector"
              align="right"
              fields={[
                { label: "Started", value: formatNetworkTimestamp(detail.startedAtMs) },
                {
                  label: detail.state === "success" ? "Completed" : "Ended",
                  value: completedFieldValue(detail),
                },
                { label: "Total duration", value: formatDuration(detail.durationMs) },
              ]}
            />
            {hasTimingValues && timing ? (
              <section className="flex flex-col gap-1.5">
                <h3 className={SECTION_LABEL}>Reported timing phases</h3>
                <FieldList
                  style="inspector"
                  align="right"
                  fields={[
                    {
                      label: "DNS",
                      value:
                        timing.dnsMs !== undefined
                          ? formatDuration(timing.dnsMs)
                          : "Not reported by SDK",
                    },
                    {
                      label: "Connect",
                      value:
                        timing.connectMs !== undefined
                          ? formatDuration(timing.connectMs)
                          : "Not reported by SDK",
                    },
                    {
                      label: "TLS",
                      value:
                        timing.tlsMs !== undefined
                          ? formatDuration(timing.tlsMs)
                          : "Not reported by SDK",
                    },
                    {
                      label: "Waiting (TTFB)",
                      value:
                        timing.waitingMs !== undefined
                          ? formatDuration(timing.waitingMs)
                          : "Not reported by SDK",
                    },
                    {
                      label: "Download",
                      value:
                        timing.downloadMs !== undefined
                          ? formatDuration(timing.downloadMs)
                          : "Not reported by SDK",
                    },
                  ]}
                />
              </section>
            ) : null}
            <p className="rounded-[4px] border border-border bg-background px-3 py-2.5 text-[11px] leading-4 text-muted">
              {hasTimingValues
                ? "Only timing phases reported by the connected SDK are shown. Missing phases are never estimated."
                : "Only total duration is available from fetch/XMLHttpRequest instrumentation. Detailed timing phases (DNS, connect, TLS, TTFB, download) were not reported by the SDK and are never estimated."}
            </p>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export function RequestDetailFooter({
  detail,
  onExport,
  exporting,
  exportDisabledReason,
}: {
  detail: NetworkDetail | null;
  onExport?: () => void;
  exporting?: boolean;
  exportDisabledReason?: string;
}) {
  const disabled = detail === null;
  const responseBody = detail?.responseBody ?? null;
  return (
    <>
      <Button
        variant="outline"
        size="xs"
        disabled={disabled}
        onClick={() => {
          if (detail) {
            void copyText(detail.url, "Request URL");
          }
        }}
      >
        <Copy aria-hidden="true" className="size-3" />
        Copy URL
      </Button>
      <Button
        variant="outline"
        size="xs"
        disabled={disabled || !responseBody}
        title={
          responseBody
            ? "Copy the captured response body"
            : "No response body was captured for this request"
        }
        onClick={() => {
          if (responseBody) {
            void copyText(rawBodyText(responseBody.value), "Response");
          }
        }}
      >
        <Copy aria-hidden="true" className="size-3" />
        Copy Response
      </Button>
      <Button
        variant="outline"
        size="xs"
        disabled={disabled}
        title="Copy a cURL command with the captured request headers (masked values are omitted)"
        onClick={() => {
          if (detail) {
            void copyText(buildCurl(detail), "cURL command");
          }
        }}
      >
        <Terminal aria-hidden="true" className="size-3" />
        Copy cURL
      </Button>
      <Button
        variant="outline"
        size="xs"
        disabled={disabled || !onExport || exporting}
        title={
          exportDisabledReason ?? "Export this sanitized request to the app data exports folder"
        }
        onClick={() => onExport?.()}
      >
        <Download aria-hidden="true" className="size-3" />
        {exporting ? "Exporting…" : "Export"}
      </Button>
    </>
  );
}
