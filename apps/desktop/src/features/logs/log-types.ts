import type { LogLevel } from "@/lib/technical";

export type LogPageDirection = "latest" | "older" | "newer";

export interface LogLevelCounts {
  trace: number;
  debug: number;
  info: number;
  warning: number;
  error: number;
}

export interface LogFacets {
  total: number;
  byLevel: LogLevelCounts;
  sources: string[];
  droppedReported: number;
}

export interface LogRow {
  id: number;
  eventId: string;
  sessionId: string;
  timestampMs: number;
  receivedAtMs: number;
  level: LogLevel;
  source: string | null;
  messagePreview: string;
  previewTruncated: boolean;
  repeatKey: string;
  argsPresent: boolean;
  stackPresent: boolean;
  messageTruncated: boolean;
  argsTruncated: boolean;
  stackTruncated: boolean;
}

export interface LogPage {
  sessionId: string;
  rows: LogRow[];
  hasOlder: boolean;
  hasNewer: boolean;
  matchedCount: number;
  facets: LogFacets;
}

export interface LogQuery {
  sessionId: string;
  direction: LogPageDirection;
  cursorId: number | null;
  limit: number;
  level: LogLevel | null;
  source: string | null;
  search: string | null;
}

export interface LogDetail {
  id: number;
  eventId: string;
  sessionId: string;
  timestampMs: number;
  receivedAtMs: number;
  level: LogLevel;
  source: string | null;
  message: string;
  messageTruncated: boolean;
  args: unknown;
  argsTruncated: boolean;
  stack: string | null;
  stackTruncated: boolean;
  repeatKey: string;
}

export type SessionLifecycleStatus = "live" | "completed" | "interrupted" | "imported";

export interface LogSessionSummary {
  sessionId: string;
  appName: string | null;
  appVersion: string | null;
  deviceName: string | null;
  platform: string | null;
  osVersion: string | null;
  clientName: string;
  clientVersion: string;
  startedAtMs: number;
  endedAtMs: number | null;
  logCount: number;
  networkCount: number;
  websocketCount?: number;
  droppedReported: number;
  lastLogAtMs: number | null;
  lastNetworkAtMs: number | null;
  identityKey?: string | null;
  deviceAlias?: string | null;
  capabilities?: string[];
  deviceId?: string | null;
  runtimeVersion?: string | null;
  name?: string | null;
  status?: SessionLifecycleStatus;
  imported?: boolean;
}

export interface ClearLogsResult {
  sessionId: string;
  cleared: number;
}

export interface ExportLogsResult {
  sessionId: string;
  path: string;
  logCount: number;
  bytes: number;
  truncated: boolean;
  exportedAtMs: number;
}

/** Unified row shape for virtualized rendering of stored or demo logs. */
export interface LogListItem {
  eventId: string;
  rowId: number | null;
  sessionId: string;
  timestampMs: number;
  receivedAtMs: number;
  level: LogLevel;
  source: string | null;
  message: string;
  messagePreview: string;
  previewTruncated: boolean;
  repeatKey: string;
  argsPresent: boolean;
  stackPresent: boolean;
  messageTruncated: boolean;
  argsTruncated: boolean;
  stackTruncated: boolean;
  seqLabel: string;
}

export interface LogGroup {
  key: string;
  row: LogListItem;
  count: number;
  firstTimestampMs: number;
}

export type TimestampDisplayMode = "clock" | "datetime" | "elapsed";
