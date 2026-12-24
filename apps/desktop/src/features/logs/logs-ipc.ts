import { invoke } from "@tauri-apps/api/core";
import type {
  ClearLogsResult,
  ExportLogsResult,
  LogDetail,
  LogPage,
  LogQuery,
  LogSessionSummary,
} from "@/features/logs/log-types";
import type { StorageHealth } from "@/features/connection/connection-types";

/**
 * Typed adapter for local log persistence commands. The webview never receives
 * raw database access; every read/write goes through these explicit commands.
 */

export async function fetchLogSessions(limit = 20): Promise<LogSessionSummary[]> {
  return invoke<LogSessionSummary[]>("list_log_sessions", { limit });
}

export async function fetchLogPage(query: LogQuery): Promise<LogPage> {
  return invoke<LogPage>("query_logs", { query });
}

export async function fetchLogDetail(
  sessionId: string,
  eventId: string,
): Promise<LogDetail | null> {
  return invoke<LogDetail | null>("get_log_detail", { sessionId, eventId });
}

export async function clearSessionLogs(sessionId: string): Promise<ClearLogsResult> {
  return invoke<ClearLogsResult>("clear_session_logs", { sessionId });
}

export async function exportSessionLogs(sessionId: string): Promise<ExportLogsResult> {
  return invoke<ExportLogsResult>("export_session_logs", { sessionId });
}

export async function fetchStorageHealth(): Promise<StorageHealth | null> {
  return invoke<StorageHealth | null>("get_storage_health");
}
