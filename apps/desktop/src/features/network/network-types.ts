import type { HttpMethod } from "@/lib/technical";

export type NetworkTransport = "fetch" | "xhr" | "websocket";
export type NetworkRequestState =
  "pending" | "open" | "success" | "failed" | "cancelled" | "interrupted";
export type NetworkBodyOmittedReason =
  "capture_disabled" | "empty" | "too_large" | "streaming" | "unsupported" | "read_error";

export interface NetworkBody {
  value: unknown;
  bytes?: number;
  truncated?: boolean;
}

export interface NetworkTiming {
  dnsMs?: number;
  connectMs?: number;
  tlsMs?: number;
  waitingMs?: number;
  downloadMs?: number;
}

export interface NetworkRow {
  id: number;
  sessionId: string;
  requestId: string;
  transport: NetworkTransport | null;
  method: HttpMethod | null;
  url: string;
  state: NetworkRequestState;
  statusCode: number | null;
  statusText: string | null;
  durationMs: number | null;
  startedAtMs: number;
  completedAtMs: number | null;
  requestSizeBytes: number | null;
  responseSizeBytes: number | null;
  errorMessage: string | null;
  hasRequestBody: boolean;
  hasResponseBody: boolean;
  requestBodyTruncated: boolean;
  responseBodyTruncated: boolean;
  requestBodyOmitted: NetworkBodyOmittedReason | null;
  responseBodyOmitted: NetworkBodyOmittedReason | null;
  hasTiming: boolean;
  openedAtMs?: number | null;
  closeCode?: number | null;
}

export interface NetworkDetail extends NetworkRow {
  requestHeaders: Record<string, string> | null;
  responseHeaders: Record<string, string> | null;
  requestBody: NetworkBody | null;
  responseBody: NetworkBody | null;
  timing: NetworkTiming | null;
  /** Fixture-only notes; real captures use omitted reasons and error messages. */
  responseBodyUnavailable?: string | null;
  responseNote?: string | null;
}

export interface NetworkFacets {
  total: number;
  failed: number;
  pending: number;
  cancelled: number;
  averageDurationMs: number | null;
  transferredBytes: number;
  droppedReported: number;
}

export interface NetworkPage {
  sessionId: string;
  rows: NetworkRow[];
  hasMore: boolean;
  matchedCount: number;
  facets: NetworkFacets;
}

export type NetworkSortField =
  "time" | "method" | "endpoint" | "status" | "transport" | "duration" | "size";
export type SortDirection = "asc" | "desc";
export type RequestMethodFilter = "all" | HttpMethod;
export type RequestStatusFilter =
  "all" | "2xx" | "3xx" | "4xx" | "5xx" | "pending" | "failed" | "cancelled";
export type RequestTypeFilter = "all" | NetworkTransport;

export type NetworkDirection = "latest" | "older" | "newer";

export interface NetworkQuery {
  sessionId: string;
  direction?: NetworkDirection;
  cursorId: number | null;
  limit: number;
  search: string | null;
  method: HttpMethod | null;
  statusGroup: Exclude<RequestStatusFilter, "all"> | null;
  transport: NetworkTransport | null;
  sortBy: NetworkSortField;
  sortDir: SortDirection;
}

export interface ClearNetworkResult {
  sessionId: string;
  cleared: number;
}

export interface ExportNetworkResult {
  sessionId: string;
  path: string;
  requestCount: number;
  bytes: number;
  truncated: boolean;
  exportedAtMs: number;
}

export type NetworkColumnId =
  "method" | "endpoint" | "status" | "type" | "duration" | "size" | "time";
