import { AlertCircle, Copy, Download, Terminal } from "lucide-react";
import { FieldList } from "@/components/FieldList";
import { JsonView } from "@/components/JsonView";
import { MethodBadge, RequestStatusBadge } from "@/components/TechnicalBadges";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { DemoRequest } from "@/features/demo/demo-data";
import { copyText } from "@/lib/clipboard";
import { formatBytes, formatDuration, formatFullTimestamp } from "@/lib/format";
import { httpStatusTone, type RequestState, type StatusTone } from "@/lib/technical";
import { cn } from "@/lib/utils";

const SECTION_LABEL =
  "font-mono text-[10px] font-medium uppercase leading-[14px] tracking-[0.07em] text-muted";

const STATE_LABELS: Record<RequestState, string> = {
  success: "Completed",
  pending: "Pending",
  failed: "Failed",
  cancelled: "Cancelled",
};

function requestEndTime(request: DemoRequest): string | null {
  if (request.durationMs === null) {
    return null;
  }
  return new Date(new Date(request.startTime).getTime() + request.durationMs).toISOString();
}

function getCompletionLabel(request: DemoRequest, endTime: string | null): string {
  if (request.state === "pending") {
    return "Still pending";
  }
  if (!endTime) {
    return request.state === "failed"
      ? "Failed"
      : request.state === "cancelled"
        ? "Cancelled"
        : "Not completed";
  }
  const prefix =
    request.state === "failed"
      ? "Failed"
      : request.state === "cancelled"
        ? "Cancelled"
        : "Completed";
  return `${prefix} ${formatFullTimestamp(endTime)}`;
}

interface RequestIssue {
  tone: "warning" | "error";
  title: string;
  body: string;
}

function getRequestIssue(request: DemoRequest): RequestIssue | null {
  const isError = request.state === "failed" || (request.status !== null && request.status >= 500);
  const isWarning = request.status !== null && request.status >= 400 && request.status < 500;
  if (!isError && !isWarning) {
    return null;
  }

  let body = request.errorMessage;
  if (!body && request.responseBody && typeof request.responseBody === "object") {
    const errorField = (request.responseBody as { error?: unknown }).error;
    if (
      errorField &&
      typeof errorField === "object" &&
      "message" in errorField &&
      typeof (errorField as { message?: unknown }).message === "string"
    ) {
      body = (errorField as { message: string }).message;
    }
  }
  if (!body) {
    body = `The fixture returned HTTP ${request.status ?? "error"}.`;
  }

  return {
    tone: isWarning ? "warning" : "error",
    title: request.status !== null ? `HTTP ${request.status}` : "Request failed",
    body,
  };
}

const STATUS_TONE_CLASS: Record<StatusTone, string> = {
  success: "text-success",
  info: "text-info",
  warning: "text-warning",
  error: "text-error",
  debug: "text-debug",
  neutral: "text-secondary",
  muted: "text-muted",
};

function statusValueClass(request: DemoRequest): string {
  if (request.state === "failed") {
    return "text-error";
  }
  if (request.state === "pending" || request.status === null) {
    return "text-secondary";
  }
  if (request.state === "cancelled") {
    return "text-muted";
  }
  return STATUS_TONE_CLASS[httpStatusTone(request.status)];
}

function statusText(request: DemoRequest): string {
  if (request.status !== null) {
    return String(request.status);
  }
  if (request.state === "failed") {
    return "Failed";
  }
  if (request.state === "pending") {
    return "Pending";
  }
  return "Cancelled";
}

function HeaderSection({
  title,
  headers,
  emptyMessage,
}: {
  title: string;
  headers: Record<string, string>;
  emptyMessage: string;
}) {
  const entries = Object.entries(headers);
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className={SECTION_LABEL}>{title}</h3>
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
    </section>
  );
}

export function RequestDetail({ request }: { request: DemoRequest }) {
  const endTime = requestEndTime(request);
  const issue = getRequestIssue(request);
  const completionLabel = getCompletionLabel(request, endTime);
  const statusValue = statusText(request);
  const statusClass = statusValueClass(request);
  const endFieldLabel = request.state === "success" ? "Completed" : "Ended";
  const endFieldValue = endTime
    ? formatFullTimestamp(endTime)
    : request.state === "pending"
      ? "Still pending"
      : request.state === "failed"
        ? "Failed"
        : request.state === "cancelled"
          ? "Cancelled"
          : "Not completed";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-1 border-b border-border px-3 py-2">
        <div className="flex items-center gap-2">
          <MethodBadge method={request.method} />
          <RequestStatusBadge status={request.status} state={request.state} variant="pill" />
          <span
            className={cn(
              "font-mono text-[11px] leading-4 text-secondary",
              request.state === "failed" && "text-error",
            )}
          >
            {formatDuration(request.durationMs)}
          </span>
          <span className="ml-auto font-mono text-[10px] leading-[14px] text-muted">
            {formatBytes(request.responseSize)}
          </span>
        </div>
        <div className="break-all font-mono text-[11px] leading-4 text-secondary">
          {request.url}
        </div>
        <div className="flex items-center gap-1.5 font-mono text-[10px] leading-[14px] text-muted">
          <span>{request.type}</span>
          <span aria-hidden="true">·</span>
          <span>Started {formatFullTimestamp(request.startTime)}</span>
          <span className="ml-auto hidden truncate text-right lg:inline">{completionLabel}</span>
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
                  value: <span className="text-[10.5px]">{request.url}</span>,
                },
                { label: "Method", value: request.method },
                {
                  label: "Status",
                  value: <span className={statusClass}>{statusValue}</span>,
                },
                { label: "Duration", value: formatDuration(request.durationMs) },
                {
                  label: "Request size",
                  value:
                    request.requestSize !== null
                      ? formatBytes(request.requestSize)
                      : "Not reported",
                },
                {
                  label: "Response size",
                  value:
                    request.responseSize !== null
                      ? formatBytes(request.responseSize)
                      : "Not reported",
                },
                { label: "Started", value: formatFullTimestamp(request.startTime) },
                { label: endFieldLabel, value: endFieldValue },
                { label: "State", value: STATE_LABELS[request.state] },
                { label: "Request ID", value: request.id },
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
              headers={request.requestHeaders}
              emptyMessage="No request headers were captured."
            />
            <HeaderSection
              title="Response headers"
              headers={request.responseHeaders}
              emptyMessage="No response headers were captured for this fixture state."
            />
          </div>
        </TabsContent>

        <TabsContent value="payload">
          <div className="px-3 pb-2 pt-2">
            {request.requestBody !== null ? (
              <JsonView value={request.requestBody} />
            ) : (
              <p className="rounded-[4px] border border-border bg-background px-3 py-2.5 text-[11px] leading-4 text-muted">
                No request body was captured for this fixture request.
              </p>
            )}
          </div>
        </TabsContent>

        <TabsContent value="response">
          <div className="flex flex-col gap-2.5 px-3 pb-2 pt-2">
            {request.responseBody !== null ? (
              <JsonView value={request.responseBody} />
            ) : (
              <p className="rounded-[4px] border border-border bg-background px-3 py-2.5 text-[11px] leading-4 text-muted">
                {request.responseBodyUnavailable ?? "No response body was captured."}
              </p>
            )}
            {request.responseNote ? (
              <p className="rounded-[4px] border px-3 py-2 text-[11px] leading-4 text-secondary tint-warning">
                {request.responseNote}
              </p>
            ) : null}
            {request.errorMessage && request.responseBody === null ? (
              <div className="flex items-start gap-2 rounded-[4px] border px-3 py-2 text-[11px] leading-4 tint-error text-error">
                <AlertCircle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{request.errorMessage}</span>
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
                { label: "Started", value: formatFullTimestamp(request.startTime) },
                { label: endFieldLabel, value: endFieldValue },
                { label: "Total duration", value: formatDuration(request.durationMs) },
              ]}
            />
            <p className="rounded-[4px] border border-border bg-background px-3 py-2.5 text-[11px] leading-4 text-muted">
              Only total duration is available for this fixture. Detailed timing phases (DNS,
              connection, TLS, waiting, download) appear only when the connected SDK reports them;
              missing phases are never estimated.
            </p>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export function RequestDetailFooter({ request }: { request: DemoRequest }) {
  return (
    <>
      <Button
        variant="outline"
        size="xs"
        onClick={() => {
          void copyText(request.url, "Request URL");
        }}
      >
        <Copy aria-hidden="true" className="size-3" />
        Copy URL
      </Button>
      <span title="Sanitized cURL export arrives in Sprint 04." className="inline-flex">
        <Button variant="outline" size="xs" disabled>
          <Terminal aria-hidden="true" className="size-3" />
          Copy cURL
        </Button>
      </span>
      <span title="Request export arrives in Sprint 04." className="inline-flex">
        <Button variant="outline" size="xs" disabled>
          <Download aria-hidden="true" className="size-3" />
          Export
        </Button>
      </span>
    </>
  );
}
