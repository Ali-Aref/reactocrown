import { invoke } from "@tauri-apps/api/core";
import type { JsonValue } from "@reactocrown/protocol";
import type {
  ExportStorageResult,
  StorageKeyDetail,
  StorageKeyPage,
  StorageMutationOperation,
  StorageMutationResult,
  StorageProviderSummary,
  StorageWriteType,
} from "@/features/storage/storage-types";

/**
 * Typed adapter over local storage inspector commands. No raw SQL, arbitrary
 * filesystem path or untrusted code crosses the webview boundary.
 */
export async function fetchStorageProviders(sessionId: string): Promise<StorageProviderSummary[]> {
  return invoke<StorageProviderSummary[]>("list_storage_providers", { sessionId });
}

export async function queryStorageKeys(params: {
  sessionId: string;
  providerId: string;
  search?: string;
  offset?: number;
  limit?: number;
}): Promise<StorageKeyPage | null> {
  return invoke<StorageKeyPage | null>("query_storage_keys", {
    query: {
      sessionId: params.sessionId,
      providerId: params.providerId,
      search: params.search ?? null,
      offset: params.offset ?? null,
      limit: params.limit ?? null,
    },
  });
}

export async function refreshStorageKeys(params: {
  sessionId: string;
  providerId: string;
  search?: string;
  offset?: number;
  limit?: number;
}): Promise<StorageKeyPage> {
  return invoke<StorageKeyPage>("refresh_storage_keys", {
    sessionId: params.sessionId,
    providerId: params.providerId,
    search: params.search ?? null,
    offset: params.offset ?? null,
    limit: params.limit ?? null,
  });
}

export async function fetchLiveStorageValue(
  sessionId: string,
  providerId: string,
  key: string,
): Promise<StorageKeyDetail> {
  return invoke<StorageKeyDetail>("fetch_storage_value", { sessionId, providerId, key });
}

export async function fetchStoredStorageValue(
  sessionId: string,
  providerId: string,
  key: string,
): Promise<StorageKeyDetail | null> {
  return invoke<StorageKeyDetail | null>("get_storage_key_detail", {
    sessionId,
    providerId,
    key,
  });
}

export async function mutateStorage(params: {
  sessionId: string;
  providerId: string;
  operation: StorageMutationOperation;
  key?: string;
  valueType?: StorageWriteType;
  value?: JsonValue;
}): Promise<StorageMutationResult> {
  return invoke<StorageMutationResult>("mutate_storage", {
    sessionId: params.sessionId,
    providerId: params.providerId,
    operation: params.operation,
    key: params.key ?? null,
    valueType: params.valueType ?? null,
    value: params.value ?? null,
  });
}

export async function exportSessionStorage(sessionId: string): Promise<ExportStorageResult> {
  return invoke<ExportStorageResult>("export_session_storage", { sessionId });
}
