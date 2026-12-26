import { invoke } from "@tauri-apps/api/core";
import type {
  ClearNetworkResult,
  ExportNetworkResult,
  NetworkDetail,
  NetworkPage,
  NetworkQuery,
  NetworkRow,
} from "@/features/network/network-types";

/**
 * Typed adapter for local network capture commands. No SQL or file access is
 * exposed to the webview; responses and exports stay bounded and sanitized.
 */
export async function fetchNetworkPage(query: NetworkQuery): Promise<NetworkPage> {
  return invoke<NetworkPage>("query_network", { query });
}

export async function fetchNetworkRows(
  sessionId: string,
  requestIds: string[],
): Promise<NetworkRow[]> {
  return invoke<NetworkRow[]>("query_network_rows", { sessionId, requestIds });
}

export async function fetchNetworkDetail(
  sessionId: string,
  requestId: string,
): Promise<NetworkDetail | null> {
  return invoke<NetworkDetail | null>("get_network_request_detail", {
    sessionId,
    requestId,
  });
}

export async function clearSessionNetwork(sessionId: string): Promise<ClearNetworkResult> {
  return invoke<ClearNetworkResult>("clear_session_network", { sessionId });
}

export async function exportSessionNetwork(sessionId: string): Promise<ExportNetworkResult> {
  return invoke<ExportNetworkResult>("export_session_network", { sessionId });
}

export async function exportNetworkRequest(
  sessionId: string,
  requestId: string,
): Promise<ExportNetworkResult> {
  return invoke<ExportNetworkResult>("export_network_request", { sessionId, requestId });
}

export async function setNetworkPreservation(enabled: boolean): Promise<boolean> {
  return invoke<boolean>("set_network_preservation", { enabled });
}
