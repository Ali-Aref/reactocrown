import type { DemoLogEntry, DemoRequest } from "@/features/demo/demo-data";
import type { HttpMethod, LogLevel } from "@/lib/technical";

export type LogLevelFilter = "all" | LogLevel;
export type LogSourceFilter = string;
export type RequestMethodFilter = "all" | HttpMethod;
export type RequestTypeFilter = "all" | "fetch" | "xhr" | "websocket";
export type RequestStatusFilter =
  "all" | "2xx" | "3xx" | "4xx" | "5xx" | "pending" | "failed" | "cancelled";

export interface DemoLogFilters {
  search: string;
  level: LogLevelFilter;
  source: LogSourceFilter;
}

export interface DemoRequestFilters {
  search: string;
  method: RequestMethodFilter;
  statusGroup: RequestStatusFilter;
  type: RequestTypeFilter;
}

function normalizeSearch(search: string): string {
  return search.trim().toLowerCase();
}

export function getDemoLogSources(logs: readonly DemoLogEntry[]): string[] {
  return Array.from(new Set(logs.map((entry) => entry.source))).sort((a, b) => a.localeCompare(b));
}

export function countDemoLogsByLevel(logs: readonly DemoLogEntry[]): Record<LogLevel, number> {
  const counts: Record<LogLevel, number> = {
    error: 0,
    warning: 0,
    info: 0,
    debug: 0,
    trace: 0,
  };
  for (const entry of logs) {
    counts[entry.level] += 1;
  }
  return counts;
}

export function filterDemoLogs(
  logs: readonly DemoLogEntry[],
  filters: DemoLogFilters,
): DemoLogEntry[] {
  const query = normalizeSearch(filters.search);
  return logs.filter((entry) => {
    if (filters.level !== "all" && entry.level !== filters.level) {
      return false;
    }
    if (filters.source !== "all" && entry.source !== filters.source) {
      return false;
    }
    if (!query) {
      return true;
    }
    const searchable = `${entry.message} ${entry.source} ${entry.level} ${
      entry.data ? JSON.stringify(entry.data) : ""
    }`.toLowerCase();
    return searchable.includes(query);
  });
}

function matchesStatusGroup(request: DemoRequest, statusGroup: RequestStatusFilter): boolean {
  switch (statusGroup) {
    case "all":
      return true;
    case "2xx":
      return request.status !== null && request.status >= 200 && request.status <= 299;
    case "3xx":
      return request.status !== null && request.status >= 300 && request.status <= 399;
    case "4xx":
      return request.status !== null && request.status >= 400 && request.status <= 499;
    case "5xx":
      return request.status !== null && request.status >= 500;
    case "pending":
      return request.state === "pending";
    case "failed":
      return request.state === "failed" || (request.status !== null && request.status >= 400);
    case "cancelled":
      return request.state === "cancelled";
  }
}

export function filterDemoRequests(
  requests: readonly DemoRequest[],
  filters: DemoRequestFilters,
): DemoRequest[] {
  const query = normalizeSearch(filters.search);
  return requests.filter((request) => {
    if (filters.method !== "all" && request.method !== filters.method) {
      return false;
    }
    if (filters.type !== "all" && request.type !== filters.type) {
      return false;
    }
    if (!matchesStatusGroup(request, filters.statusGroup)) {
      return false;
    }
    if (!query) {
      return true;
    }
    return `${request.path} ${request.url} ${request.method}`.toLowerCase().includes(query);
  });
}

export interface DemoNetworkSummary {
  total: number;
  failed: number;
  pending: number;
  averageDurationMs: number | null;
  transferredBytes: number;
}

export function getDemoNetworkSummary(requests: readonly DemoRequest[]): DemoNetworkSummary {
  let failed = 0;
  let pending = 0;
  let durationTotal = 0;
  let durationCount = 0;
  let transferredBytes = 0;

  for (const request of requests) {
    if (request.state === "pending") {
      pending += 1;
    }
    if (request.state === "failed" || (request.status !== null && request.status >= 400)) {
      failed += 1;
    }
    if (request.status !== null && request.durationMs !== null) {
      durationTotal += request.durationMs;
      durationCount += 1;
    }
    if (request.responseSize !== null) {
      transferredBytes += request.responseSize;
    }
  }

  return {
    total: requests.length,
    failed,
    pending,
    averageDurationMs: durationCount > 0 ? Math.round(durationTotal / durationCount) : null,
    transferredBytes,
  };
}
