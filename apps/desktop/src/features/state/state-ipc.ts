import { invoke } from "@tauri-apps/api/core";
import type { JsonValue } from "@reactocrown/protocol";
import type {
  StateEditResult,
  StateStoreDetail,
  StateStoreSummary,
} from "@/features/state/state-types";

/**
 * Typed adapter over local state inspection commands. No raw SQL, filesystem
 * or arbitrary code paths cross the webview boundary.
 */
export async function fetchStateStores(sessionId: string): Promise<StateStoreSummary[]> {
  return invoke<StateStoreSummary[]>("list_state_stores", { sessionId });
}

export async function fetchStateStoreDetail(
  sessionId: string,
  storeId: string,
): Promise<StateStoreDetail | null> {
  return invoke<StateStoreDetail | null>("get_state_store_detail", { sessionId, storeId });
}

export async function requestStateResync(sessionId: string, storeId?: string): Promise<void> {
  await invoke("request_state_resync", { sessionId, storeId: storeId ?? null });
}

export async function editStateValue(
  sessionId: string,
  storeId: string,
  path: string,
  value: JsonValue,
  expectedRevision?: number,
): Promise<StateEditResult> {
  return invoke<StateEditResult>("edit_state", {
    sessionId,
    storeId,
    path,
    value,
    expectedRevision: expectedRevision ?? null,
  });
}
