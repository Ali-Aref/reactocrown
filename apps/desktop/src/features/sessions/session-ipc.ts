import { invoke } from "@tauri-apps/api/core";
import type {
  ExportSessionArchiveResult,
  ImportSessionArchiveResult,
  SessionLibraryPage,
  SessionLibraryQuery,
  SessionSearchResults,
  SessionStorageUsage,
} from "@/features/sessions/session-types";

/** Typed IPC wrappers for the Sessions library, search and archive commands. */
export async function fetchSessionLibrary(query: SessionLibraryQuery): Promise<SessionLibraryPage> {
  return invoke<SessionLibraryPage>("list_session_library", {
    query: {
      search: query.search ?? null,
      status: query.status ?? null,
      offset: query.offset ?? null,
      limit: query.limit ?? null,
    },
  });
}

export async function renameSession(sessionId: string, name: string | null): Promise<void> {
  return invoke<void>("rename_session", { sessionId, name });
}

export async function deleteSession(sessionId: string): Promise<{
  sessionId: string;
  deletedLogs: number;
  deletedRequests: number;
}> {
  return invoke("delete_session", { sessionId });
}

export async function fetchSessionStorageUsage(): Promise<SessionStorageUsage> {
  return invoke<SessionStorageUsage>("get_session_storage_usage");
}

export async function searchSessionData(
  sessionId: string,
  query: string,
  limit = 6,
): Promise<SessionSearchResults> {
  return invoke<SessionSearchResults>("search_session_data", { sessionId, query, limit });
}

export async function exportSessionArchive(
  sessionId: string,
): Promise<ExportSessionArchiveResult | null> {
  return invoke<ExportSessionArchiveResult | null>("export_session_archive", { sessionId });
}

export async function importSessionArchive(): Promise<ImportSessionArchiveResult | null> {
  return invoke<ImportSessionArchiveResult | null>("import_session_archive");
}
