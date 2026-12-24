import { DEMO_LOGS, DEMO_REQUESTS } from "@/features/demo/demo-data";
import { countDemoLogsByLevel, getDemoNetworkSummary } from "@/features/demo/demo-filters";
import type { LogRow, LogSessionSummary } from "@/features/logs/log-types";
import type { NetworkRow } from "@/features/network/network-types";
import { demoRequestToRow } from "@/features/network/network-format";
import type {
  ActivityBucket,
  HttpStatusCounts,
  SessionOverview,
} from "@/features/overview/overview-types";

const ACTIVITY_BUCKETS = 30;
const ACTIVITY_BUCKET_MS = 60_000;

function demoLogRow(id: string, index: number, entry: (typeof DEMO_LOGS)[number]): LogRow {
  const timestampMs = Date.parse(entry.timestamp);
  const safeTimestamp = Number.isNaN(timestampMs) ? 0 : timestampMs;
  return {
    id: index + 1,
    eventId: id,
    sessionId: "demo-fixture",
    timestampMs: safeTimestamp,
    receivedAtMs: safeTimestamp,
    level: entry.level,
    source: entry.source,
    messagePreview: entry.message.slice(0, 300),
    previewTruncated: entry.message.length > 300,
    repeatKey: `${entry.level}|${entry.source}|${entry.message}`,
    argsPresent: Boolean(entry.data),
    stackPresent: Boolean(entry.stack),
    messageTruncated: false,
    argsTruncated: false,
    stackTruncated: false,
  };
}

function demoSessionSummary(): LogSessionSummary {
  const logTimes = DEMO_LOGS.map((entry) => Date.parse(entry.timestamp)).filter(Number.isFinite);
  const requestTimes = DEMO_REQUESTS.map((request) => Date.parse(request.startTime)).filter(
    Number.isFinite,
  );
  const startedAtMs = Math.min(...logTimes, ...requestTimes);
  const endedAtMs = Math.max(...logTimes, ...requestTimes);
  const lastLogAtMs = logTimes.length > 0 ? Math.max(...logTimes) : null;
  const lastNetworkAtMs = requestTimes.length > 0 ? Math.max(...requestTimes) : null;
  return {
    sessionId: "demo-fixture",
    identityKey: null,
    deviceAlias: null,
    appName: "Ledger Lantern (Demo)",
    appVersion: null,
    deviceName: "Pixel 8 Emulator (fictional)",
    platform: "Android",
    osVersion: "15",
    clientName: "@reactocrown/react-native",
    clientVersion: "0.1.0",
    startedAtMs,
    endedAtMs,
    logCount: DEMO_LOGS.length,
    networkCount: DEMO_REQUESTS.length,
    droppedReported: 0,
    lastLogAtMs,
    lastNetworkAtMs,
    capabilities: ["logs", "network"],
  };
}

function buildStatusCounts(rows: readonly NetworkRow[]): HttpStatusCounts {
  const counts: HttpStatusCounts = {
    success: 0,
    redirect: 0,
    clientError: 0,
    serverError: 0,
    failed: 0,
    pending: 0,
    cancelled: 0,
    interrupted: 0,
    unknown: 0,
  };
  for (const row of rows) {
    if (row.state === "pending") {
      counts.pending += 1;
    } else if (row.state === "cancelled") {
      counts.cancelled += 1;
    } else if (row.state === "interrupted") {
      counts.interrupted += 1;
    } else if (row.statusCode !== null && row.statusCode >= 200 && row.statusCode <= 299) {
      counts.success += 1;
    } else if (row.statusCode !== null && row.statusCode >= 300 && row.statusCode <= 399) {
      counts.redirect += 1;
    } else if (row.statusCode !== null && row.statusCode >= 400 && row.statusCode <= 499) {
      counts.clientError += 1;
    } else if (row.statusCode !== null && row.statusCode >= 500) {
      counts.serverError += 1;
    } else if (row.state === "failed") {
      counts.failed += 1;
    } else {
      counts.unknown += 1;
    }
  }
  return counts;
}

function buildActivity(
  logRows: readonly LogRow[],
  networkRows: readonly NetworkRow[],
): ActivityBucket[] {
  if (logRows.length === 0 && networkRows.length === 0) {
    return [];
  }
  const anchor = Math.max(
    ...logRows.map((row) => row.timestampMs),
    ...networkRows.map((row) => row.startedAtMs),
    1,
  );
  const windowEnd = (Math.floor(anchor / ACTIVITY_BUCKET_MS) + 1) * ACTIVITY_BUCKET_MS;
  const windowStart = windowEnd - ACTIVITY_BUCKETS * ACTIVITY_BUCKET_MS;
  const buckets: ActivityBucket[] = Array.from({ length: ACTIVITY_BUCKETS }, (_, index) => {
    const startMs = windowStart + index * ACTIVITY_BUCKET_MS;
    return {
      startMs,
      endMs: startMs + ACTIVITY_BUCKET_MS,
      logs: 0,
      logErrors: 0,
      network: 0,
    };
  });
  for (const row of logRows) {
    const index = Math.floor((row.timestampMs - windowStart) / ACTIVITY_BUCKET_MS);
    if (index >= 0 && index < buckets.length) {
      buckets[index]!.logs += 1;
      if (row.level === "error") {
        buckets[index]!.logErrors += 1;
      }
    }
  }
  for (const row of networkRows) {
    const index = Math.floor((row.startedAtMs - windowStart) / ACTIVITY_BUCKET_MS);
    if (index >= 0 && index < buckets.length) {
      buckets[index]!.network += 1;
    }
  }
  return buckets;
}

export function buildDemoOverview(): SessionOverview {
  const session = demoSessionSummary();
  const logLevels = countDemoLogsByLevel(DEMO_LOGS);
  const networkSummary = getDemoNetworkSummary(DEMO_REQUESTS);
  const networkRows = DEMO_REQUESTS.map((request, index) => demoRequestToRow(request, index));
  const logRows = DEMO_LOGS.map((entry, index) => demoLogRow(entry.id, index, entry)).reverse();
  const recentErrors = logRows.filter((row) => row.level === "error").slice(0, 8);
  const recentFailedRequests = networkRows
    .filter(
      (row) =>
        row.state === "failed" ||
        row.state === "interrupted" ||
        (row.statusCode !== null && row.statusCode >= 400),
    )
    .sort((left, right) => right.startedAtMs - left.startedAtMs || right.id - left.id)
    .slice(0, 8);
  const statusCounts = buildStatusCounts(networkRows);
  return {
    session,
    generatedAtMs: session.endedAtMs ?? Date.now(),
    logTotal: DEMO_LOGS.length,
    logLevels,
    networkTotal: networkSummary.total,
    networkFailed: networkSummary.failed,
    networkPending: networkSummary.pending,
    networkCancelled: DEMO_REQUESTS.filter((request) => request.state === "cancelled").length,
    networkInterrupted: 0,
    networkAverageDurationMs: networkSummary.averageDurationMs,
    networkTransferredBytes: networkSummary.transferredBytes,
    statusCounts,
    recentErrors,
    recentFailedRequests,
    activity: buildActivity(logRows, networkRows),
  };
}
