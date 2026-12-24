import { sessionDeviceLabel } from "@/features/devices/device-context";
import { formatFullTimestampMs } from "@/features/logs/log-format";
import type { LogSessionSummary } from "@/features/logs/log-types";
import type { HttpStatusCounts } from "@/features/overview/overview-types";
import { formatDuration } from "@/lib/format";

export const OVERVIEW_DEMO_DEVICE = "Pixel 8 Emulator (fictional)";
export const OVERVIEW_DEMO_APP = "Ledger Lantern (Demo)";

export function notReported(value: string | null | undefined): string {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : "Not reported";
}

export function formatOverviewHeadline(session: LogSessionSummary | null, isDemo: boolean): string {
  if (isDemo) {
    return `Session overview · ${OVERVIEW_DEMO_APP} · ${OVERVIEW_DEMO_DEVICE}`;
  }
  if (!session) {
    return "Session overview";
  }
  const app = `${session.appName ?? "App not reported"}${
    session.appVersion ? ` ${session.appVersion}` : ""
  }`;
  const device = sessionDeviceLabel(session);
  const platform = session.platform ?? "platform not reported";
  return `Session overview · ${app} · ${device} (${platform})`;
}

export function formatOverviewDuration(
  session: LogSessionSummary | null,
  liveStartMs: number | null,
  nowMs: number,
): string {
  if (liveStartMs !== null) {
    return formatElapsed(liveStartMs, nowMs);
  }
  if (!session || !session.startedAtMs || !session.endedAtMs) {
    return "Not reported";
  }
  if (session.endedAtMs < session.startedAtMs) {
    return "Not reported";
  }
  return formatElapsed(session.startedAtMs, session.endedAtMs);
}

export function formatElapsed(startMs: number, endMs: number): string {
  const totalSeconds = Math.max(0, Math.floor((endMs - startMs) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  return `${seconds}s`;
}

export function formatAverageDuration(averageMs: number | null): string {
  return averageMs === null ? "Not reported" : formatDuration(averageMs);
}

export function formatOverviewStart(startedAtMs: number): string {
  const formatted = formatFullTimestampMs(startedAtMs);
  return formatted === "—" ? "Not reported" : formatted;
}

export function formatCompactCount(value: number): string {
  return Math.max(0, value).toLocaleString("en-US");
}

export interface StatusDistributionItem {
  key: keyof HttpStatusCounts;
  label: string;
  count: number;
  tone: "success" | "info" | "warning" | "error" | "muted" | "neutral";
}

export function statusDistributionItems(counts: HttpStatusCounts): StatusDistributionItem[] {
  const items: StatusDistributionItem[] = [
    { key: "success", label: "2xx", count: counts.success, tone: "success" },
    { key: "redirect", label: "3xx", count: counts.redirect, tone: "info" },
    { key: "clientError", label: "4xx", count: counts.clientError, tone: "warning" },
    { key: "serverError", label: "5xx", count: counts.serverError, tone: "error" },
    { key: "failed", label: "Failed", count: counts.failed, tone: "error" },
    { key: "pending", label: "Pending", count: counts.pending, tone: "muted" },
    { key: "cancelled", label: "Cancelled", count: counts.cancelled, tone: "muted" },
    { key: "interrupted", label: "Interrupted", count: counts.interrupted, tone: "warning" },
    { key: "unknown", label: "Unknown", count: counts.unknown, tone: "neutral" },
  ];
  return items.filter((item) => item.count > 0);
}
