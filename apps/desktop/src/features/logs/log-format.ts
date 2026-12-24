import type { DemoLogEntry } from "@/features/demo/demo-data";
import type {
  LogDetail,
  LogFacets,
  LogGroup,
  LogListItem,
  LogRow,
  LogSessionSummary,
  TimestampDisplayMode,
} from "@/features/logs/log-types";
import type { LogLevel } from "@/lib/technical";
import { sessionDeviceLabel } from "@/features/devices/device-context";

export const LOG_PAGE_SIZE = 250;
export const LOG_NEWER_PAGE_SIZE = 500;
export const MAX_LOADED_LOGS = 12_000;

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

export function formatTimestampMs(
  ms: number,
  mode: TimestampDisplayMode,
  sessionStartMs = 0,
): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return "—";
  }
  if (mode === "elapsed") {
    const start = Number.isFinite(sessionStartMs) && sessionStartMs > 0 ? sessionStartMs : ms;
    const delta = ms - start;
    const sign = delta < 0 ? "-" : "+";
    return `${sign}${(Math.abs(delta) / 1000).toFixed(3)}s`;
  }
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(
    date.getMilliseconds(),
    3,
  )}`;
  if (mode === "clock") {
    return clock;
  }
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${clock}`;
}

export function formatFullTimestampMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return "—";
  }
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absolute = Math.abs(offsetMinutes);
  const offset = `${sign}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)}`;
  return `${formatTimestampMs(ms, "datetime")} ${offset}`;
}

export function formatLogHeadline(session: LogSessionSummary | null, isDemo: boolean): string {
  if (isDemo) {
    return "Runtime console · Ledger Lantern (Demo) · Pixel 8 Emulator (fictional)";
  }
  if (!session) {
    return "Runtime console";
  }
  const app = `${session.appName ?? "App not reported"}${
    session.appVersion ? ` ${session.appVersion}` : ""
  }`;
  const device = sessionDeviceLabel(session);
  const platform = session.platform ?? "platform not reported";
  return `Runtime console · ${app} · ${device} · ${platform} · started ${formatFullTimestampMs(
    session.startedAtMs,
  )}`;
}

export function formatSessionOptionLabel(session: LogSessionSummary): string {
  const app = session.appName ?? session.deviceName ?? "Session";
  const date = new Date(session.startedAtMs);
  const stamp = Number.isNaN(date.getTime())
    ? "unknown time"
    : `${date.toLocaleString("en-US", { month: "short", day: "numeric" })} ${pad(
        date.getHours(),
      )}:${pad(date.getMinutes())}`;
  return `${app} · ${stamp} · ${session.logCount} logs`;
}

export function relativeSessionDescription(session: LogSessionSummary): string {
  const app = session.appName ?? "Application not reported";
  const device = sessionDeviceLabel(session);
  const platform = session.platform ?? "platform not reported";
  return `${app}${session.appVersion ? ` ${session.appVersion}` : ""} · ${device} · ${platform}`;
}

export function rowToListItem(row: LogRow): LogListItem {
  return {
    eventId: row.eventId,
    rowId: row.id,
    sessionId: row.sessionId,
    timestampMs: row.timestampMs,
    receivedAtMs: row.receivedAtMs,
    level: row.level,
    source: row.source,
    message: row.messagePreview,
    messagePreview: row.messagePreview,
    previewTruncated: row.previewTruncated,
    repeatKey: row.repeatKey,
    argsPresent: row.argsPresent,
    stackPresent: row.stackPresent,
    messageTruncated: row.messageTruncated,
    argsTruncated: row.argsTruncated,
    stackTruncated: row.stackTruncated,
    seqLabel: `Seq #${row.id}`,
  };
}

export function demoEntryToListItem(entry: DemoLogEntry, index: number): LogListItem {
  const timestampMs = Date.parse(entry.timestamp);
  const repeatKey = `${entry.level}|${entry.source}|${entry.message}`;
  const shortId = entry.id.split("-").pop() ?? String(index + 1);
  return {
    eventId: entry.id,
    rowId: null,
    sessionId: "demo-fixture",
    timestampMs: Number.isNaN(timestampMs) ? 0 : timestampMs,
    receivedAtMs: Number.isNaN(timestampMs) ? 0 : timestampMs,
    level: entry.level,
    source: entry.source,
    message: entry.message,
    messagePreview: entry.message,
    previewTruncated: false,
    repeatKey,
    argsPresent: Boolean(entry.data),
    stackPresent: Boolean(entry.stack),
    messageTruncated: false,
    argsTruncated: false,
    stackTruncated: false,
    seqLabel: `#${shortId}`,
  };
}

export function demoEntryToDetail(entry: DemoLogEntry): LogDetail {
  const timestampMs = Date.parse(entry.timestamp);
  return {
    id: Number.parseInt(entry.id.split("-").pop() ?? "0", 10) || 0,
    eventId: entry.id,
    sessionId: "demo-fixture",
    timestampMs: Number.isNaN(timestampMs) ? 0 : timestampMs,
    receivedAtMs: Number.isNaN(timestampMs) ? 0 : timestampMs,
    level: entry.level,
    source: entry.source,
    message: entry.message,
    messageTruncated: false,
    args: entry.data ?? null,
    argsTruncated: false,
    stack: entry.stack ?? null,
    stackTruncated: false,
    repeatKey: `${entry.level}|${entry.source}|${entry.message}`,
  };
}

export function demoFacets(entries: readonly DemoLogEntry[]): LogFacets {
  const byLevel: Record<LogLevel, number> = {
    trace: 0,
    debug: 0,
    info: 0,
    warning: 0,
    error: 0,
  };
  for (const entry of entries) {
    byLevel[entry.level] += 1;
  }
  return {
    total: entries.length,
    byLevel,
    sources: Array.from(new Set(entries.map((entry) => entry.source))).sort((left, right) =>
      left.localeCompare(right),
    ),
    droppedReported: 0,
  };
}

/** Collapses only adjacent events that share the exact captured repeat key. */
export function groupAdjacentLogs(rows: readonly LogListItem[]): LogGroup[] {
  const groups: LogGroup[] = [];
  for (const row of rows) {
    const previous = groups[groups.length - 1];
    if (previous && previous.row.repeatKey === row.repeatKey) {
      previous.count += 1;
      previous.row = row;
      continue;
    }
    groups.push({
      key: row.eventId,
      row,
      count: 1,
      firstTimestampMs: row.timestampMs,
    });
  }
  return groups;
}
