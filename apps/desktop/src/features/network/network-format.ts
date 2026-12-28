import type { DemoRequest } from "@/features/demo/demo-data";
import { formatFullTimestampMs } from "@/features/logs/log-format";
import type { LogSessionSummary } from "@/features/logs/log-types";
import type { NetworkDetail, NetworkRow } from "@/features/network/network-types";
import { sessionDeviceLabel } from "@/features/devices/device-context";

export const NETWORK_PAGE_SIZE = 250;
export const NETWORK_NEWER_PAGE_SIZE = 500;
export const MAX_LOADED_REQUESTS = 5_000;

export function formatEndpoint(url: string): string {
  if (!url) {
    return "Unknown endpoint";
  }
  try {
    const parsed = new URL(url);
    const endpoint = `${parsed.pathname}${parsed.search}`;
    return endpoint.length > 0 ? endpoint : url;
  } catch {
    return url;
  }
}

export function formatNetworkHeadline(session: LogSessionSummary | null, isDemo: boolean): string {
  if (isDemo) {
    return "HTTP inspector · Ledger Lantern (Demo) · Pixel 8 Emulator (fictional)";
  }
  if (!session) {
    return "HTTP inspector";
  }
  const app = `${session.appName ?? "App not reported"}${
    session.appVersion ? ` ${session.appVersion}` : ""
  }`;
  const device = sessionDeviceLabel(session);
  const platform = session.platform ?? "platform not reported";
  return `HTTP inspector · ${app} · ${device} (${platform})`;
}

export function formatNetworkSessionOptionLabel(session: LogSessionSummary): string {
  const app = session.appName ?? session.deviceName ?? "Session";
  const date = new Date(session.startedAtMs);
  const stamp = Number.isNaN(date.getTime())
    ? "unknown time"
    : `${date.toLocaleString("en-US", { month: "short", day: "numeric" })} ${String(
        date.getHours(),
      ).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  return `${app} · ${stamp} · ${session.networkCount} requests${
    session.websocketCount && session.websocketCount > 0
      ? ` · ${session.websocketCount} WebSocket`
      : ""
  }`;
}

export function formatNetworkTimestamp(ms: number): string {
  return formatFullTimestampMs(ms);
}

export function formatNetworkClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return "—";
  }
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}:${String(date.getSeconds()).padStart(2, "0")}`;
}

export function formatNetworkDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) {
    return "—";
  }
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(2)} s`;
  }
  return `${Math.round(ms)} ms`;
}

export function formatNetworkStatus(row: NetworkRow): string {
  if (row.transport === "websocket") {
    return networkStateLabel(row.state, "websocket");
  }
  if (row.statusCode !== null) {
    return String(row.statusCode);
  }
  switch (row.state) {
    case "pending":
      return "Pending";
    case "open":
      return "Open";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    case "interrupted":
      return "Interrupted";
    default:
      return "Completed";
  }
}

export function networkStateLabel(
  state: NetworkRow["state"],
  transport?: NetworkRow["transport"] | null,
): string {
  if (transport === "websocket") {
    switch (state) {
      case "pending":
        return "Connecting";
      case "open":
        return "Open";
      case "success":
        return "Closed";
      case "failed":
        return "Failed";
      case "cancelled":
        return "Cancelled";
      case "interrupted":
        return "Interrupted";
    }
  }
  switch (state) {
    case "pending":
      return "Pending";
    case "open":
      return "Open";
    case "success":
      return "Completed";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    case "interrupted":
      return "Interrupted";
  }
}

export function bodyOmittedMessage(
  reason: NonNullable<NetworkRow["responseBodyOmitted"]>,
  side: "request" | "response",
  detail?: Pick<NetworkDetail, "responseBodyUnavailable" | "responseSizeBytes">,
): string {
  if (side === "response" && detail?.responseBodyUnavailable) {
    return detail.responseBodyUnavailable;
  }
  const subject = side === "request" ? "Request body" : "Response body";
  switch (reason) {
    case "capture_disabled":
      return `${subject} capture is disabled. Enable body capture in the SDK config and keep "Allow request/response body capture" on in desktop Settings.`;
    case "empty":
      return side === "request" ? "No request body was sent." : "No response body was received.";
    case "too_large":
      return `${subject} exceeded the capture limit and was not stored. The app still received its full ${
        side === "request" ? "request" : "response"
      }.`;
    case "streaming":
      return `${subject} was streaming or of unknown length and was not read by the inspector. The app's stream was not consumed or altered.`;
    case "unsupported":
      return `${subject} uses a type that is not supported for safe capture.`;
    case "read_error":
      return `${subject} could not be read for inspection. The app still received its original ${
        side === "request" ? "request" : "response"
      }.`;
  }
}

export function parseQueryParams(url: string): Array<{ key: string; value: string }> {
  if (!url) {
    return [];
  }
  try {
    const parsed = new URL(url, "http://127.0.0.1");
    const params: Array<{ key: string; value: string }> = [];
    parsed.searchParams.forEach((value, key) => {
      params.push({ key, value });
    });
    return params;
  } catch {
    return [];
  }
}

function escapeSingleQuote(value: string): string {
  return value.replace(/'/g, `'\\''`);
}

export function buildCurl(detail: NetworkDetail): string {
  const method = detail.method ?? "GET";
  const lines = [`curl -X ${method} '${escapeSingleQuote(detail.url)}'`];
  for (const [key, value] of Object.entries(detail.requestHeaders ?? {})) {
    lines.push(`  -H '${escapeSingleQuote(`${key}: ${value}`)}'`);
  }
  if (detail.requestBody) {
    if (detail.requestBody.truncated) {
      lines.push("  # request body omitted: truncated at capture limit");
    } else {
      const raw =
        typeof detail.requestBody.value === "string"
          ? detail.requestBody.value
          : JSON.stringify(detail.requestBody.value);
      if (raw && raw !== "null" && raw !== "undefined") {
        lines.push(`  --data-raw '${escapeSingleQuote(raw)}'`);
      }
    }
  }
  return lines.join(" \\\n");
}

export function demoRequestToRow(request: DemoRequest, index: number): NetworkRow {
  const startedAtMs = Date.parse(request.startTime) || 0;
  const completedAtMs =
    request.durationMs !== null && startedAtMs > 0 ? startedAtMs + request.durationMs : null;
  return {
    id: index + 1,
    sessionId: "demo-fixture",
    requestId: request.id,
    transport: request.type,
    method: request.method,
    url: request.url,
    state: request.state,
    statusCode: request.status,
    statusText: null,
    durationMs: request.durationMs,
    startedAtMs,
    completedAtMs,
    requestSizeBytes: request.requestSize,
    responseSizeBytes: request.responseSize,
    errorMessage: request.errorMessage,
    hasRequestBody: request.requestBody !== null,
    hasResponseBody: request.responseBody !== null,
    requestBodyTruncated: false,
    responseBodyTruncated: false,
    requestBodyOmitted: null,
    responseBodyOmitted: null,
    hasTiming: false,
  };
}

export function demoRequestToDetail(request: DemoRequest, index: number): NetworkDetail {
  const row = demoRequestToRow(request, index);
  let responseBodyOmitted: NetworkDetail["responseBodyOmitted"] = null;
  if (request.responseBody === null && request.responseBodyUnavailable) {
    if (request.state === "failed") {
      responseBodyOmitted = "unsupported";
    } else if (request.state === "cancelled") {
      responseBodyOmitted = "empty";
    } else if (request.state === "pending") {
      responseBodyOmitted = "empty";
    } else if (request.status === 304) {
      responseBodyOmitted = "empty";
    } else {
      responseBodyOmitted = "unsupported";
    }
  }
  return {
    ...row,
    responseBodyOmitted,
    requestHeaders: { ...request.requestHeaders },
    responseHeaders: { ...request.responseHeaders },
    requestBody: request.requestBody !== null ? { value: request.requestBody } : null,
    responseBody: request.responseBody !== null ? { value: request.responseBody } : null,
    timing: null,
    responseBodyUnavailable: request.responseBodyUnavailable,
    responseNote: request.responseNote,
  };
}

export function demoRequestToRowList(requests: readonly DemoRequest[]): NetworkRow[] {
  return requests.map((request, index) => demoRequestToRow(request, index));
}

export interface NetworkFilterValues {
  search: string;
  method: string;
  statusGroup: string;
  transport: string;
}

export function rowMatchesNetworkFilters(row: NetworkRow, filters: NetworkFilterValues): boolean {
  const query = filters.search.trim().toLowerCase();
  if (filters.method !== "all" && row.method !== filters.method) {
    return false;
  }
  if (filters.transport !== "all" && row.transport !== filters.transport) {
    return false;
  }
  if (filters.statusGroup !== "all") {
    const status = row.statusCode;
    const matches = (() => {
      switch (filters.statusGroup) {
        case "2xx":
          return status !== null && status >= 200 && status <= 299;
        case "3xx":
          return status !== null && status >= 300 && status <= 399;
        case "4xx":
          return status !== null && status >= 400 && status <= 499;
        case "5xx":
          return status !== null && status >= 500;
        case "pending":
          return row.state === "pending" || row.state === "open";
        case "failed":
          return row.state === "failed" || (status !== null && status >= 400);
        case "cancelled":
          return row.state === "cancelled";
        default:
          return true;
      }
    })();
    if (!matches) {
      return false;
    }
  }
  if (query.length === 0) {
    return true;
  }
  return `${row.url} ${row.method ?? ""} ${row.statusCode ?? ""}`.toLowerCase().includes(query);
}

export function filterDemoNetworkRows(
  rows: readonly NetworkRow[],
  filters: NetworkFilterValues,
): NetworkRow[] {
  return rows.filter((row) => rowMatchesNetworkFilters(row, filters));
}

export function sortNetworkRows(
  rows: readonly NetworkRow[],
  sortBy: keyof Pick<
    NetworkRow,
    | "startedAtMs"
    | "method"
    | "url"
    | "statusCode"
    | "transport"
    | "durationMs"
    | "responseSizeBytes"
  >,
  direction: "asc" | "desc",
): NetworkRow[] {
  const factor = direction === "asc" ? 1 : -1;
  const compare = (left: NetworkRow, right: NetworkRow): number => {
    const a = left[sortBy];
    const b = right[sortBy];
    if (a === b) {
      return (left.id - right.id) * factor;
    }
    if (a === null || a === undefined) {
      return 1;
    }
    if (b === null || b === undefined) {
      return -1;
    }
    if (typeof a === "number" && typeof b === "number") {
      return (a - b) * factor || (left.id - right.id) * factor;
    }
    return String(a).localeCompare(String(b)) * factor || (left.id - right.id) * factor;
  };
  return [...rows].sort(compare);
}
