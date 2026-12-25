import type { LogLevel } from "@/lib/technical";
import type { LogSessionSummary, SessionLifecycleStatus } from "@/features/logs/log-types";

export type { SessionLifecycleStatus };

export interface SessionLibraryQuery {
  search?: string | null;
  status?: SessionLifecycleStatus | "all" | null;
  offset?: number;
  limit?: number;
}

export interface SessionLibraryEntry extends LogSessionSummary {
  diskBytes: number;
}

export interface SessionLibraryPage {
  entries: SessionLibraryEntry[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface SessionStorageUsage {
  databaseBytes: number;
  sessionCount: number;
  logCount: number;
  networkCount: number;
  retentionDays: number;
  maxSessions: number;
  maxTotalSessionBytes: number;
  maxLogsPerSession: number;
  maxRequestsPerSession: number;
}

export interface ExportSessionArchiveResult {
  sessionId: string;
  path: string;
  bytes: number;
  logCount: number;
  networkCount: number;
  truncated: boolean;
  exportedAtMs: number;
}

export interface ImportSessionArchiveResult {
  sessionId: string;
  originalSessionId: string;
  duplicate: boolean;
  session: LogSessionSummary;
  logCount: number;
  networkCount: number;
  truncated: boolean;
  importedAtMs: number;
}

export interface LogSearchHit {
  eventId: string;
  timestampMs: number;
  level: LogLevel;
  source: string | null;
  messagePreview: string;
  previewTruncated: boolean;
}

export interface NetworkSearchHit {
  requestId: string;
  method: string | null;
  url: string;
  state: string;
  statusCode: number | null;
  startedAtMs: number;
}

export interface SessionSearchResults {
  sessionId: string;
  query: string;
  logs: LogSearchHit[];
  network: NetworkSearchHit[];
  logsTruncated: boolean;
  networkTruncated: boolean;
}
