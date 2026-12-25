import type { SessionLibraryEntry } from "@/features/sessions/session-types";
import type { LogSessionSummary, SessionLifecycleStatus } from "@/features/logs/log-types";
import type { BadgeTone } from "@/components/ui/badge";

export interface SessionStatusMeta {
  status: SessionLifecycleStatus;
  label: string;
  tone: BadgeTone;
  description: string;
}

export function sessionLifecycleStatus(
  session: Pick<LogSessionSummary, "status" | "endedAtMs" | "imported">,
): SessionLifecycleStatus {
  if (session.status) {
    return session.status;
  }
  if (session.imported) {
    return "imported";
  }
  return session.endedAtMs === null || session.endedAtMs === undefined ? "live" : "completed";
}

export function sessionStatusMeta(status: SessionLifecycleStatus): SessionStatusMeta {
  switch (status) {
    case "live":
      return {
        status,
        label: "Live",
        tone: "success",
        description: "Active live session · capture continues locally",
      };
    case "completed":
      return {
        status,
        label: "Historical",
        tone: "neutral",
        description: "Completed historical session · read-only",
      };
    case "interrupted":
      return {
        status,
        label: "Interrupted",
        tone: "warning",
        description: "Interrupted session · recovered read-only after unclean close",
      };
    case "imported":
      return {
        status,
        label: "Imported",
        tone: "info",
        description: "Imported local archive · historical read-only",
      };
  }
}

export function sessionDisplayName(
  session: Pick<
    LogSessionSummary,
    "sessionId" | "name" | "appName" | "appVersion" | "deviceName" | "deviceAlias" | "platform"
  >,
): string {
  const explicit = session.name?.trim();
  if (explicit) {
    return explicit;
  }
  const app = session.appName?.trim();
  if (app) {
    return session.appVersion ? `${app} ${session.appVersion}` : app;
  }
  const device = session.deviceAlias?.trim() || session.deviceName?.trim();
  if (device) {
    return device;
  }
  return `Session ${session.sessionId.slice(0, 8)}`;
}

export function sessionSecondaryName(
  session: Pick<LogSessionSummary, "name" | "appName" | "appVersion">,
): string | null {
  if (!session.name?.trim()) {
    return null;
  }
  const app = session.appName?.trim();
  if (!app) {
    return null;
  }
  return session.appVersion ? `${app} ${session.appVersion}` : app;
}

export function formatSessionTimestamp(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) {
    return "Not recorded";
  }
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) {
    return "Not recorded";
  }
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function formatSessionDuration(
  session: Pick<
    LogSessionSummary,
    "startedAtMs" | "endedAtMs" | "lastLogAtMs" | "lastNetworkAtMs" | "status"
  >,
  nowMs: number,
): string {
  const started = session.startedAtMs;
  if (!Number.isFinite(started) || started <= 0) {
    return "—";
  }
  const status = sessionLifecycleStatus(session);
  const ended =
    session.endedAtMs ??
    (status === "live"
      ? nowMs
      : Math.max(session.lastLogAtMs ?? 0, session.lastNetworkAtMs ?? 0) || null);
  if (!ended || ended < started) {
    return status === "live" ? "Live" : "—";
  }
  const totalSeconds = Math.max(0, Math.round((ended - started) / 1000));
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}h ${String(remainingMinutes).padStart(2, "0")}m`;
}

export function formatSessionNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return "0";
  }
  return Math.max(0, Math.trunc(value)).toLocaleString("en-US");
}

export function isSessionEntry(value: unknown): value is SessionLibraryEntry {
  return typeof value === "object" && value !== null && "sessionId" in value;
}
